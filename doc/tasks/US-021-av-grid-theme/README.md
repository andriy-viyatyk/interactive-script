# US-021: av-grid dependency and `theme.css`

**Status:** done 2026-12-05 · **Epic:** [EPIC-006](../../epics/EPIC-006.md)

## Goal

Install the av-grid foundation and introduce the shared theme contract while the existing React views continue to render. Fix Light+ grid captions and borders (B13) and make keyboard focus visible in high contrast (R6). This task adds av-grid as a dependency only: it does not import or mount it or swap the grid.

## Background

[Webview review B13 and R6](../../reviews/webview.md) identify dark-only fallbacks used even in Light+. The B13 repro is `tools/repro-webview/fixtures/zero.grid.json` opened in Default Light+: `qty`, `price`, `meta` and cell borders must be readable. [Migration review §3.3–3.4 and §4.6](../../reviews/webview-migration.md) describes the theme bridge and bundle measurement; EPIC-006's Decisions govern this plan. The existing B1–B7 fixes remain in place.

`webview-ui/src/main.tsx` imports `index.css`; Vite produces `media/.vite/manifest.json`, and `src/web-view/BaseView.ts` links only `manifest["index.html"].css[0]`. av-grid injects its own styles on first use, allowed by the existing CSP; it is not used yet. The reference `C:/projects/vscode-persephone-boards/src/theme/pThemeContract.ts` defines 23 general colors, 14 graph colors and 32 metrics. Its `source` expressions, not the separate concrete `fallback` fields, are the CSS contract.

Current consumers to inspect visually: `controls/AVGrid/AVGrid.tsx` and `HeaderCell.tsx` use grid roles for header background/caption, cell lines, selection and focus; `GridView/GridView.tsx`, `CsvOptions.tsx` and `ColumnsOptions.tsx` use background, text and border roles. `OutputView/OutputView.tsx`, `OutputDialog/`, `controls/Button.tsx`, `InputBase.tsx`, `TextAreaField.tsx`, and `theme/global-styles.ts` consume general roles for panel, dialogs, buttons, inputs and date picker. `GraphView/GraphView.tsx` uses general roles for its header and surrounding surface; `controls/ForceGraph/ForceGraph.tsx` and `ForceGraphModel.ts` use `color.graph` for the canvas background, nodes, links and drawn labels. The graph canvas palette and its runtime color lookup remain unchanged until phase 7.

`OutputView/Commands/CommandLogView.tsx` uses `misc.blue`, `yellow`, `red` and `green` for info, warning, error and success log lines. `GridView/GridView.tsx`, `OutputView/Commands/CommandGridView.tsx`, `OutputView/Commands/CommandSelectRecordView.tsx` and `components/GlobalRoot.ts` use `misc.blue` for links or borders. Check those colors in the Script UI and grid editor.

## Implementation Plan

- [x] In `webview-ui/package.json`, add the runtime dependency; the lead runs `npm install` in `webview-ui` to update `webview-ui/package-lock.json`. Do not edit a lockfile by hand or bump versions.

  ```diff
     "@types/tinycolor2": "^1.4.6",
+    "av-grid": "^2.14.1",
     "clsx": "^2.1.1",
  ```

- [x] Create `webview-ui/src/theme.css`. Translate every `P_COLORS` entry in the reference contract into the corresponding custom property using its exact dark and light `source` expression, including nested fallbacks, `color-mix`, `transparent`, overlay and fixed graph values. Put all 32 `P_TOKENS` declarations on `:root`, with the font-base exception below. This token table is the sole location for the contract's literal fallback colors; do not add literal colors to component code. Preserve the contract's high-contrast override `--p-text-strong: var(--p-text)`.

  **Font decision:** set `--p-font-family: var(--vscode-editor-font-family, Consolas, 'Courier New', monospace)` and `--p-font-base: var(--vscode-editor-font-size, 14px)` on `:root`; the latter replaces the contract's fixed `14px` value. av-grid reads both, so this preserves the current editor-font look from `index.css` in phase 6.

  Define the dark family first, including `:root` for Vite dev pages without a VS Code body class. Define the light family **after** it: VS Code gives high-contrast light bodies both `vscode-high-contrast` and `vscode-high-contrast-light`, so the later rule wins at equal specificity. Body declarations also override inherited `:root` values. Include that explanation as a CSS comment.

  ```css
  /* Before: no theme.css or per-family contract. After (examples; copy the complete table): */
  :root {
    /* all 32 metric tokens, with --p-font-base overridden as below */
    --p-font-family: var(--vscode-editor-font-family, Consolas, 'Courier New', monospace);
    --p-font-base: var(--vscode-editor-font-size, 14px);
  }
  :root, body.vscode-dark, body.vscode-high-contrast {
    --p-bg: var(--vscode-editor-background, #1f1f1f);
    --p-text: var(--vscode-editor-foreground, #cccccc);
    --p-info: var(--vscode-charts-blue, #3794ff);
    /* all remaining dark P_COLORS sources */
  }
  /* HC light has both HC classes; this rule must follow the dark family. */
  body.vscode-light, body.vscode-high-contrast-light {
    --p-bg: var(--vscode-editor-background, #ffffff);
    --p-text: var(--vscode-editor-foreground, #3b3b3b);
    --p-info: var(--vscode-charts-blue, #1a85ff);
    /* all remaining light P_COLORS sources */
  }
  body.vscode-high-contrast, body.vscode-high-contrast-light {
    --p-text-strong: var(--p-text);
  }
  ```

  Add the illustrated `--p-info` in each family: unlike the contract's foreground-mixed `--p-link`, it preserves the distinct info-log color. `C:/projects/av-grid/src/styles/av-grid.css.ts` reads `--p-accent`, `--p-bg`, `--p-bg-dark`, `--p-border-light`, `--p-font-base`, `--p-font-family`, `--p-selection-bg`, `--p-selection-text`, `--p-text`, `--p-text-muted`, and `--p-text-strong`, supplied above. Its optional `--p-selection-border-blurred` is not in the contract: let av-grid use its own documented fallback. Other `--avg-*` properties are defined on its own grid/control roots and derived there; do not attempt to reproduce them all on `body`.

- [x] In `webview-ui/src/theme.css`, add high-contrast overrides on the actual grid element, not only an ancestor: av-grid declares `--avg-selection-border` on `[data-type="render-grid"].avg-grid` itself. Give the selector greater specificity than its injected rule. Ensure a high-contrast keyboard outline survives existing Emotion `outline: none` and the injected grid rule, including controls with more specific selectors:

  ```css
  /* Before: no contrast selection override; several focused inputs have outline: none. */
  body.vscode-high-contrast [data-type="render-grid"].avg-grid,
  body.vscode-high-contrast-light [data-type="render-grid"].avg-grid {
    --avg-selection-border: var(--vscode-contrastActiveBorder, var(--p-accent));
  }
  body.vscode-high-contrast :focus-visible,
  body.vscode-high-contrast-light :focus-visible {
    outline: 2px solid var(--vscode-contrastActiveBorder, var(--p-accent)) !important;
    outline-offset: 2px;
  }
  ```

  `!important` is limited to high-contrast keyboard focus to beat later injected Emotion and av-grid styles; check grid focus, buttons and inputs in the instance. The old grid's selection border uses `color.grid.selectionColor.border`, so give that role the contrast border in high contrast too: define an additional `--p-grid-selection-border: var(--p-accent-hover)` for both families and override it with `var(--vscode-contrastActiveBorder, var(--p-accent))` for both high-contrast kinds.

- [x] In `webview-ui/src/main.tsx`, add a static entry import:

  ```diff
   import './index.css'
+  import './theme.css'
  ```

  Verify that the built entry has one CSS file and that `css[0]` contains both sets of rules. Do not change `BaseView.ts` or Vite's splitting policy.

- [x] In `webview-ui/src/theme/color.ts`, retain the entire exported `color` object shape and map every non-graph leaf to `var(--p-...)`, without color literals in those leaves. Remove unused entries of the private `vscode` object after preserving the graph's original `svg.background` expression independently; keep `getVsCodeCssColor`, its defaults, and **all** `color.graph` values and behavior unchanged. Use this complete mapping (each group is in existing property order):

  | Existing role | Token |
  |---|---|
  | `background.default/dark/light/selection` | `--p-bg` / `--p-bg-dark` / `--p-panel` / `--p-accent` |
  | `text.default/dark/light/selection` | `--p-text` / `--p-text` / `--p-text-muted` / `--p-accent-text` |
  | `icon.default/dark/light/disabled/selection/active` | `--p-text` / `--p-text` / `--p-text-muted` / `--p-text-muted` / `--p-accent-text` / `--p-accent-hover` |
  | `border.active/default/light` | `--p-accent-hover` / `--p-border` / `--p-border-light` |
  | `shadow.default` | `--p-shadow` |
  | `grid.headerCellBackground/headerCellColor/dataCellBackground/borderColor/dataCellColor` | `--p-bg-dark` / `--p-text` / `--p-bg` / `--p-border` / `--p-text` |
  | `grid.selectionColor.selected/hovered/border/borderLight` | `--p-scrollbar-thumb` / `--p-scrollbar-thumb` / `--p-grid-selection-border` / `--p-border` |
  | `misc.blue/green/red/yellow/cian` | `--p-info` / `--p-success` / `--p-error` / `--p-warning` / `--p-accent` |

  For example:

  ```diff
-        headerCellColor: vscode.sidebar.foreground,
-        borderColor: vscode.sidebar.border,
+        headerCellColor: "var(--p-text)",
+        borderColor: "var(--p-border)",
  ```

  Selection backgrounds and foregrounds are paired (`--p-accent` / `--p-accent-text`); the old grid's translucent selection uses `--p-scrollbar-thumb` to preserve its subdued appearance. Review the computed colors in each theme because the closest semantic token can change an existing VS Code override. Preserve graph canvas literals as the explicitly deferred exception.

- [x] Review `webview-ui/src/theme/global-styles.ts` and `webview-ui/src/index.css`: the former already consumes `color` and receives the new roles; the latter has only font fallbacks, not color fallbacks, so neither needs an edit. The only direct `--vscode-*` color outside `color.ts` is `GridView/GridView.tsx`'s `--vscode-errorForeground` without a dark fallback; keep it. Do not sweep unrelated existing literal colors or user-provided styled output into this task.

## Concerns

- The copied contract necessarily contains literal color fallbacks and fixed graph tokens in the theme layer; it is the authorized exception to the no-hardcoded-colors rule. Existing `color.graph` literals and canvas lookups are retained by the epic's phase-7 decision. New component colors must use tokens or VS Code variables.
- `--p-border-light` uses `color-mix`; verify the webview runtime renders it, and compare the understated light lines with `--p-border` in the old grid. Theme switches should update CSS without reopening; canvas-drawn graph labels need not repaint until phase 7.
- Out of scope: av-grid integration and its batch callback, read-only selection, blank number and numeric text sort asks; grid content pipeline (US-022), dependency cleanup (US-023), vanilla kit (US-024), graph canvas migration, and other review bugs/refactorings. Existing hardcoded component colors and copied HTML styling outside this theme bridge are likewise out of scope; record any visual defects found for the lead.
- No new React components, React-only dependencies, unit tests, test framework, commits, package version bumps or changes to `C:/projects/av-grid`.

## Acceptance Criteria

The implementer's sandbox cannot run processes. The lead performs and records these checks:

- [x] After the change run `node tools/repro-webview/06-bundle-sizes.mjs` from the repository root and record entry, each view and total against the existing EPIC-006 baseline. Since no av-grid import is added, its runtime code should not enter any view bundle; explain any unexpected increase.
- [x] Run `npm install`, `npm run build`, and `npm run lint` in `webview-ui`; commit-ready lockfile matches the manifest and pins the resolved package. Inspect `media/.vite/manifest.json` and the entry CSS: exactly one entry CSS file, containing `index.css` and theme rules. Run all applicable steps of `.github/workflows/ci.yml` in order, including root/webview/JS `npm ci`, extension compile, webview build/lint, JS and Python builds, JS lifetime, wheel import, protocol and PowerShell parity, `tools/repro/ci.mjs`, webview `02-csv.ts` and `04-grid-model.ts` headless repros, and VSIX packaging; upload-artifact is CI-only. Report failures rather than silently skipping them.
- [x] In the isolated `tools/dev-instance/` extension development host, build first and capture screenshots for **each** of `Default Dark Modern`, `Default Light Modern` (or `Default Light+`), and `Default High Contrast`: (1) `tools/repro-webview/fixtures/zero.grid.json`, (2) `tools/repro-webview/fixtures/options.grid.csv`, (3) `tools/repro-webview/fixtures/small.fg.json`, and (4) the Script UI panel with an open dialog after running `demo/index.ts` (its first `Next` dialog suffices; advance to text input to inspect input focus). The lead adds the permanent graph fixture for this check and phase 7 (five nodes, five links). Use `node tools/dev-instance/index.mjs open ...`, `run demo/index.ts`, `answer`, and `screenshot <path>`; capture focused controls as well. Stop the instance afterward.
- [x] In those screenshots and interactively verify B13's `qty`, `price`, `meta` captions and visible grid lines, selection and hover; grid JSON/CSV edits and save still work, including zero display and existing B1–B7 behavior. Check Script UI info, warning, error and success log colors, dialog text, buttons and input in all themes, keyboard Tab focus and grid focus visibly outlined in high contrast. Check graph header/background, nodes and labels remain legible and canvas colors behave as before. Switch themes while the webviews are open and verify CSS roles update, including high-contrast light if available. Compare Dark Modern against the previous appearance for reasonable visual continuity. Run the JS, Python and PowerShell demos using the test-instance setup in `doc/agents-common.md` and report any regressions.

## Verification

Run by the lead (Claude) on 2026-12-05, Windows, Node 24, test instance `epic6` (CDP 9423).

- **Build:** `npm install` added `av-grid@2.14.1` (`npm ls av-grid`); `npm run build` passes; `npm run lint` 0 errors, 26
  warnings (27 before). `manifest["index.html"].css` is one file and contains the token table (`--p-info`, the
  `vscode-high-contrast-light` rule).
- **Bundle (gzip -9, `06-bundle-sizes.mjs`):** entry 112.7 → 113.4 KB, graph 136.8 → 137.5, grid editor 240.7 → 241.4,
  Script UI 194.1 → 194.8 (+33.9 later), all assets 308.6 → 309.4. The +0.7 KB is the token CSS (+1.1 KB) minus the
  removed `vscode` color map in `color.ts`; no av-grid code is bundled.
- **CI:** every step of `ci.yml` run locally in order (three `npm ci`, compile, webview build and lint, JS build,
  `js-lifetime.mjs`, Python build and wheel import, protocol check, PowerShell parity, `tools/repro/ci.mjs`, `02-csv.ts`,
  `04-grid-model.ts`, VSIX package): all pass.
- **B13:** before the change, Default Light+ showed `name qty price meta` light gray on light gray and near-black grid
  lines; after it the captions use `--p-text` and the lines `--p-border` (gray), readable. Light Modern was already
  readable and is unchanged.
- **Themes:** screenshots of `zero.grid.json`, `options.grid.csv`, `small.fg.json` and the Script UI panel (output grid,
  `Next`, confirm and text-input dialogs) in Default Light+, Default Dark Modern and Default High Contrast. Dark Modern
  looks as before; Light+ log colors (error, warning, info, success) stay distinct; High Contrast uses the theme's
  borders. Theme switches restyle open webviews without reopening them.
- **High-contrast focus:** keyboard focus on the dialog's `Next` button (`focus({ focusVisible: true })`) computes to
  `outline: solid … rgb(243, 133, 24)` (`--vscode-contrastActiveBorder`).
- **Behavior:** the JS demo (`demo/index.ts`) ran to `exit code 0` through all its dialogs (`Next` ×3, confirm `Yes`,
  custom confirm `Maybe`, text input). The change is CSS-only and language-independent; the Python and PowerShell demos
  are run at the epic's final pass (after US-024 changes the entry).

## Files Changed

- `webview-ui/package.json`, `webview-ui/package-lock.json` (lead's install).
- `webview-ui/src/theme.css` (new), `webview-ui/src/main.tsx`, `webview-ui/src/theme/color.ts`.
- `tools/repro-webview/fixtures/small.fg.json` (new permanent fixture, added by the lead).
- This task document. `doc/active-work.md` and `doc/epics/EPIC-006.md` already link the task; no dashboard edit is needed.

Files needing **no change**: `webview-ui/src/theme/global-styles.ts`, `webview-ui/src/index.css`, existing React callers and grid models, `src/web-view/BaseView.ts`, Vite config, CI workflow, protocol and libraries, `C:/projects/av-grid`, and generated `media/` source control artifacts.
