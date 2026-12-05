# EPIC-006: Webview foundation (roadmap phase 5)

**Status:** completed 2026-12-05 · **Started:** 2026-12-05 · **Roadmap:** [Phase 5 — Webview foundation](../roadmap.md#phase-5--webview-foundation-migration-steps-12)

## Goal

Lay the framework-free foundation that phases 6 (grid editor), 7 (graph) and 8 (Script UI output view) build on,
without converting any view yet: av-grid 2.14.1 as a dependency, one static `theme.css` that maps VS Code's theme
variables to av-grid's `--p-*` tokens, one framework-free grid content pipeline and column inference
(`grid-data.ts`), the dead dependencies gone, and a minimal vanilla UI kit with a vanilla entry dispatcher. React keeps
rendering the three views until phase 8; the old React grid keeps working until phase 6 replaces it.

**Done when** (migration plan §4.6 steps 1–2): `npm run build` and every CI step pass; a headless script round-trips
the grid fixtures through `grid-data.ts`; in the isolated test instance the grid editor (JSON and CSV), the graph view
and the Script UI panel render and work as before (the JS, Python and PowerShell demos run), in a dark and a light
theme; the webview bundle per view is recorded before and after.

## Scope

| Roadmap item | Source | Task |
|---|---|---|
| Add `av-grid@2.14.1` | [webview-migration.md](../reviews/webview-migration.md) §4.6 step 1 | US-021 |
| `theme.css`: `--p-*` per `body.vscode-light / vscode-dark / vscode-high-contrast`, visible focus outline from `--vscode-contrastActiveBorder` | [webview.md](../reviews/webview.md) R6, B13; migration §3.3 | US-021 |
| `grid-data.ts`: `lastContent` → `parse(content, format, options)` → `{ columns, rows }` at open, on outside changes and on option changes | R2 (B1–B6, B19, B20) | US-022 |
| One column inference for all four grids | R9 (B15, B16) | US-022 |
| `csv-parse` / `csv-stringify` replaced by av-grid's `csvToRecords` / `recordsToCsv` | R4; migration §2.2 | US-022 |
| Workarounds for the av-grid gaps that the pipeline owns (blank number, numeric text sort) as pure helpers | migration §2.4 | US-022 |
| Remove `moment`, `tinycolor2`, `uuid`, `react-dom/server` in the grid chunk; `@types/d3` to devDependencies; R8 dead code | R3, R4, R8 | US-023 |
| Minimal vanilla kit (view base, `h`, icons, button, text field, text area, checkbox, radio, combo, menu, popover, spinner, `renderUiText`) | migration §4.2, step 2 | US-024 |
| Vanilla entry dispatcher that lazy-loads the remaining React views | migration §4.5, step 2 | US-024 |
| Bundle size per view, before and after | migration §3.4 | every task; tool `tools/repro-webview/06-bundle-sizes.mjs` |

Out of scope: converting any view (phases 6–8), the av-grid swap of the old React grid (no `av-grid/react` stopgap),
graph canvas colors (phase 7), the Script UI's `contextmenu` handling (B21, phase 6/8), changes to av-grid itself,
releasing and version bumps.

## Task breakdown

Order US-021 → US-022 → US-023 → US-024, implemented one at a time (they share `webview-ui/package.json`, the lock file
and the entry). Plans are written in parallel against the decisions below.

1. **US-021 — av-grid dependency and `theme.css`.** `av-grid` in `webview-ui` dependencies; `src/theme.css` with the
   `--p-*` table per theme kind and a focus outline for high contrast; imported by the entry so it lands in the entry's
   one stylesheet. `theme/color.ts` is re-pointed at the `--p-*` tokens, so the current React views get per-theme
   fallbacks now (structural fix for B13). Verify: grid editor, graph and Script UI in Dark+, Light+ and a high
   contrast theme; Light+ header captions and grid lines readable (`tools/repro-webview/fixtures/zero.grid.json`).
2. **US-022 — `grid-data.ts`: one content pipeline and one column inference.** Framework-free module used by the React
   grid editor at open, on outside changes and on option changes, and by the three Script UI grids for columns. CSV
   through av-grid's helpers; `csv-parse` and `csv-stringify` removed. The CI repros `02-csv.ts` and `04-grid-model.ts`
   are ported to the new module and a round-trip script covers the fixtures. Verify: the round-trip script; grid editor
   edit / add / delete / outside change / CSV option change on the JSON and CSV fixtures; the output-grid,
   select-record and grid-input demos.
3. **US-023 — Dead dependencies and dead code.** `moment`, `tinycolor2` (+ types), `uuid` (→ `crypto.randomUUID()`),
   `react-dom/server` in "Copy formatted" (→ a string template that also fixes the `<th>` data cells), `@types/d3` to
   devDependencies, the R8 list. Verify: build, lint, copy-as-formatted in the grid editor, bundle sizes.
4. **US-024 — Vanilla kit and entry dispatcher.** `src/ui/*` per migration §4.2, built on av-grid's `Popover`,
   `VirtualList`, `Menu`/`showMenu`, `createButton`/`createIconButton` and `Observable`; `main.ts` becomes the vanilla
   entry that reads `appInput`, receives the initial document and lazy-loads a React mount module for the three
   views. Verify: the three views unchanged in the test instance; a dev-only gallery of the kit in a dark and a light
   theme; React no longer in the entry chunk.

## Decisions

- **av-grid from npm, named imports only.** `av-grid` `^2.14.1` (2.14.1 is the newest; the lock file pins it) from
  npm, imported as named exports from `"av-grid"`. It ships one ESM file without a `sideEffects` flag, but it
  tree-shakes per statement: measured with esbuild (minified, gzip), the CSV helpers alone cost 1.7 KB, the kit parts
  (`Popover`, `showMenu`, `createButton`, `createIconButton`, `VirtualList`, `Observable`) 15.5 KB, the whole grid
  65.6 KB. So the React grid chunk can use the CSV helpers now without loading the grid. `av-grid/react` is not used.
- **av-grid's stylesheet.** av-grid injects its own `<style>` on first use (`injectStyles`, default on). The webview
  CSP (`src/web-view/BaseView.ts`) already allows `style-src 'unsafe-inline'`, so nothing changes on the host. The
  entry still has exactly one CSS file (`index.css` + `theme.css`), which the host reads as
  `manifest["index.html"].css[0]`.
- **Token table.** Copied from vscode-persephone-boards' `src/theme/pThemeContract.ts` (the general colors and the
  metric tokens; the graph tokens too, unused until phase 7), written as static CSS: the dark family under
  `body.vscode-dark` and `body.vscode-high-contrast`, the light family under `body.vscode-light` and
  `body.vscode-high-contrast-light`. High contrast also sets `--avg-selection-border` and a visible
  `:focus-visible` outline from `--vscode-contrastActiveBorder`. No colors in TypeScript.
- **`color.ts` follows the tokens now (US-021).** Re-pointing the existing React views at `var(--p-…)` is the cheapest
  way to prove the token table in all three views before phase 6 and fixes B13 (Light+ header text and borders) for
  users in the meantime. `color.ts` is deleted in phase 8. The graph's canvas colors stay as they are until phase 7.
- **The React grid adopts `grid-data.ts` now (US-022).** R2/R9 are framework-free by design, so the old grid editor
  and the three Script UI grids call them in phase 5; phase 6 then only swaps the grid widget. `grid-data.ts` returns a
  neutral column model (`key`, `name`, `width`, `dataType`, `options`, `hidden`, `readonly`); a small adapter in the
  React code maps it to the old grid's `Column`, and phase 6 maps it to av-grid's. Path: `webview-ui/src/grid-data.ts`
  (one module, as the roadmap names it).
- **av-grid gaps (migration §2.4) in phase 5.** `grid-data.ts` exports pure helpers for the two gaps that belong to the
  content model: blank / whitespace number input → `undefined` (B10; av-grid's `defaultValidate` gives `0`) and a
  numeric-aware sort value for columns of numeric text (B18). Phase 6 wires them into av-grid's `validate` and
  `sortValue`. The other two gaps (batch data-changed callback, read-only selection) are view concerns and stay in
  phases 6 and 8. The roadmap's "av-grid asks" are re-checked against 2.14.1 and refreshed.
- **Kit verification without a consumer (US-024).** No view uses the kit before phase 6, so it is checked through a
  gallery that exists only in Vite development mode (`npm start` in `webview-ui`, dropped from the production build),
  opened in the test instance in a dark and a light theme; no test hooks in the product.
- **Bundle measurement.** `tools/repro-webview/06-bundle-sizes.mjs` (added by the lead) reports the entry and each
  view's load from `media/.vite/manifest.json` (gzip level 9). Baseline before this epic, at
  `eef34ba`: entry 112.7 KB; graph view 136.8 KB; grid editor 240.7 KB; Script UI 194.1 KB (+33.9 KB date picker on
  first use); all assets 308.6 KB gz / 1045.2 KB raw in 9 files.
- **Delegation.** Plans by Codex on the policy model, implementation by Codex on Luna in a fresh session, no commits,
  no unit tests. Codex's sandbox cannot spawn processes, run Vite or install packages, so `npm install`, the builds, CI
  steps, repros and test-instance checks are run by Claude (`DEV_INSTANCE=epic6`, CDP 9423, inspector 9424).

- **CSV reading: av-grid's parser plus one strict-quote check (US-022 review).** The first plan wrapped
  `csvToRecords` in a pre-scan tokenizer with sentinel encoding and line-ending normalization, which duplicates a
  parser. Kept only a short strict-quote scan (a malformed file shows an error and is never rewritten, as with the old
  `csv-parse` without `relax_quotes`) and accepted av-grid's other differences, listed in US-022: a record that is a
  single empty field is dropped like an empty line (single-column empty rows were already lost on save before), CR, LF
  and CRLF each end a record, a BOM stays in the first field, whitespace-only input has no rows.
- **Log colors through tokens (US-021 review).** `color.misc` colors the Script UI's info / warn / error / success
  lines; mapping info to the contract's `--p-link` (mixed with the foreground) would mute it, so `theme.css` adds one
  token, `--p-info` (`--vscode-charts-blue`). Fonts: `--p-font-family` / `--p-font-base` come from the VS Code editor
  font, so phase 6's av-grid matches today's grid.
- **Bundle tool stays generic (US-024 review).** Every dynamic import of the entry is a view; `react-root.tsx` is
  counted for views that share its chunks and the row says `react` or `vanilla`. Phases 6–8 need no tool change.
- **`document-bootstrap.ts` is imported statically (US-024 verification).** It is 0.8 KB of vanilla code needed before
  every grid view; a dynamic import added a round trip.
- **The per-view cost of the split (US-024).** Moving React out of the entry costs about 3.5 KB gzipped per view
  (chunk overhead and the kit CSS in the entry); accepted, because the entry fell from 113 to 5 KB and the cost
  disappears as each view stops loading React.
- **Kit CSS lives in the entry stylesheet (US-024).** The host links only `manifest["index.html"].css[0]`; the kit CSS
  is small. Lazy-chunk CSS (Vite `<link>` insertion under the webview CSP) is untested here; phase 6 checks it before
  relying on per-view CSS files.

## Results

Bundle per view (gzip -9, `06-bundle-sizes.mjs`):

| Load | Before (`eef34ba`) | US-021 | US-022 | US-023 | US-024 (end) |
|---|---|---|---|---|---|
| Entry | 112.7 | 113.4 | 113.4 | 113.4 | 5.1 |
| Grid editor | 240.7 | 241.4 | 224.9 | 154.1 | 157.6 |
| Graph view | 136.8 | 137.5 | 137.5 | 137.5 | 140.9 |
| Script UI (+ date picker on first use) | 194.1 (+33.9) | 194.8 | 178.4 | 157.8 | 161.4 (+33.9) |
| All assets | 308.6 (9 files) | 309.4 | 293.0 | 222.2 | 225.8 (13 files) |

Bugs fixed on the way (review IDs): B13 (Light+ grid header and borders), B15 (grid input without `columns`), B16
(`hidden` / `readonly` in output grid and select-record), B20 (deleting every CSV row kept the header); B1–B6 stay
fixed structurally through `grid-data.ts`. Runtime dependencies removed: `csv-parse`, `csv-stringify`, `moment`,
`tinycolor2`, `uuid` (and `@types/tinycolor2`; `@types/d3` moved to devDependencies); added: `av-grid`.

## Tasks

| ID | Title | Status |
|---|---|---|
| [US-021](../tasks/US-021-av-grid-theme/README.md) | av-grid dependency and `theme.css` | done |
| [US-022](../tasks/US-022-grid-data/README.md) | `grid-data.ts`: one content pipeline and one column inference | done |
| [US-023](../tasks/US-023-dead-dependencies/README.md) | Dead dependencies and dead code | done |
| [US-024](../tasks/US-024-vanilla-kit/README.md) | Vanilla kit and entry dispatcher | done |

## Found, not in scope

- **`answer` and the date dialogs.** `tools/dev-instance` `answer` does not find the `input.date` dialog's buttons
  (they are not in `.dialog-buttons`); the date dialogs were answered with direct clicks. Phase 8 replaces the dialog
  markup, so fix the tool with it (roadmap phase 8). The select-record path of `answer` was fixed in US-022.
- **Typing into a dropdown (`options`) cell of a grid input** was not exercised; editing plain cells and the reply
  shape were. Phase 8's vanilla grid input re-checks it.
- **`#intrnl-id` can collide with a user column of that name** (pre-existing; US-022 kept the behavior). Phase 6
  can keep the row id outside the row object (av-grid `getRowKey` over a `WeakMap` or a symbol key).
- **The av-grid asks** in the roadmap now include `VirtualList.setSearch` → `onSearch` and a strict mode for
  `csvToRecords` (both worked around here).
- **Out-of-scope bugs still open:** B9–B12, B14, B17, B18, B21 (phases 6 and 8), and the demo component files under
  native TypeScript stripping (backlog).
