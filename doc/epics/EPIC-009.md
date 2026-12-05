# EPIC-009: Script UI output view, framework-free (roadmap phase 8)

**Status:** completed 2026-12-06 · **Started:** 2026-12-05 · **Roadmap:** [Phase 8 — Script UI output view, framework-free](../roadmap.md#phase-8--script-ui-output-view-framework-free-migration-steps-56)

## Goal

Convert the Script UI panel (the bottom panel view and the separate script panels) from React to framework-free
TypeScript on the phase 5 foundation (`theme.css`, the `ui/` kit, `grid-data.ts` / `grid-columns.ts`, av-grid, the
`main.ts` entry), then delete React, Emotion, zustand and every other React-only dependency and file (migration steps
5–6), so the webview ships no UI framework at all. The protocol is the contract: every library version that works
today, the agent `panel` node (EPIC-005) and the separate panels keep working unchanged.

**Done when** (roadmap phase 8, migration §4.6 steps 5–6): every JS, Python and PowerShell demo runs to completion in
the isolated test instance with every dialog answered; the old-library compat fixtures pass; the agent `panel` node
pushes, reads and gets dialog answers; a 10k-line log loop stays responsive (headless model path in the order of
EPIC-001's 20 ms for 10,000 messages); focus, Tab order and Enter-to-submit work in every dialog; Dark+, Light+ and High
Contrast look right; `webview-ui/package.json` has no React-era dependency; every `ci.yml` step passes; bundle sizes are
recorded before and after.

## Scope

| Roadmap item | Source | Task |
|---|---|---|
| `OutputModel` (array + `Map` index, per-entry UI state), a measured-row list, an entry factory (`command → view`), per-entry error fallback | migration §4.3, §4.6 step 5; roadmap phase 8 | US-029 |
| Display entries: `log.*` (plain and styled text), `output.text` (text block, updated in place), `output.progress` (updated in place), `output.grid` (av-grid) | migration §4.3 | US-029 |
| The output view ignores commands it does not know (old webview + newer library: `hello`, `off.console.*`) | roadmap phase 8 (EPIC-003) | US-029 |
| Separate panel header (title, Run/Stop, Clear), `clear`, `ping` replay, `script.start` / `script.stop`, focus restore (`handleVSCodeDoubleFocus`) | parity | US-029 |
| B8 for the Script UI (the vanilla model has no immer; 10k-line loop) | webview.md B8, R5 | US-029 |
| `03-state-perf.ts` ported to the new model | EPIC-001 / US-006 | US-029 |
| `tools/dev-instance` `panel` / panel discovery on the new markup | EPIC-004 tooling | US-029 |
| Dialog and inline inputs: `input.buttons`, `input.confirm`, `input.text`, `input.checkboxes`, `input.radioboxes`, `input.date`, `inline.confirm`, `inline.text`, `inline.date`, `inline.select`, `file.showOpen`, `file.showOpenFolder`, `file.showSave` | migration §4.3 | US-030 |
| Focus, Tab order, Enter-to-submit in every dialog | migration §4.7 | US-030 |
| Date input decision (roadmap open decision 2); B14 (date-only preset one day early west of UTC) | roadmap; webview.md B14 | US-030 |
| B21 for the Script UI (native context menu on text inputs) | webview.md B21 | US-030 |
| `tools/dev-instance` `answer` finds every dialog, including the date dialogs | roadmap phase 8 (EPIC-006) | US-030 |
| `input.grid` and `input.selectRecord` on av-grid; the grid editor's clipboard handling for Script UI grids; read-only selection after the answer; typing and paste re-checked under CDP input | migration §4.3 (G4, G5); EPIC-007 | US-031 |
| B22 (select-record defaults and filtering: docs vs code) | webview.md B22 | US-031 |
| `answer --record` and grid input on the new markup | EPIC-006 | US-031 |
| Delete React, Emotion, zustand, immer, react-dnd, react-datepicker, react-tooltip, floating-ui, react-error-boundary, clsx, use-sync-external-store, `@vitejs/plugin-react`, the React eslint plugins and `@types/react*`; delete `controls/`, `common/`, `dialogs/`, `theme/` (React parts), `components/`, `react-root.tsx`; eslint and tsconfig without JSX | migration §4.4, §4.6 step 6; roadmap phase 8 | US-032 |
| Docs: `documentation/`, READMEs, `doc/agents-common.md` (no frameworks), roadmap | — | US-032 + epic close |

Not phase 8 (stay open or elsewhere): a shared log-view package with Persephone (roadmap "Later"; the user does not want
it yet), changes to av-grid (recorded as "av-grid asks"), the vscode-persephone-boards follow-ups from EPIC-005,
persisting CSV options, releasing and version bumps.

## Task breakdown

Order US-029 → US-030 → US-031 → US-032, implemented one at a time. US-029 switches `main.ts` to the vanilla view;
between US-029 and US-031 the inputs that are not ported yet render the per-entry fallback (nothing is released in
between). US-030 and US-031 are planned against US-029's reviewed plan while US-029 is implemented.

1. **US-029 — Vanilla output view core and display entries.** `webview-ui/src/views/output/`: `OutputModel`, the list
   on av-grid's `MeasuredRowGrid`, the entry factory and error fallback, the header, the display entries, unknown
   commands ignored; `main.ts` dispatches `output` to it; the headless perf repro and the dev-instance panel reader move
   to the new code.
2. **US-030 — Dialog and inline inputs.** The shared dialog frame (header, body, buttons, answered state), every
   non-grid input, the date input, focus / Tab / Enter, native context menu on inputs, dev-instance `answer`.
3. **US-031 — Grid input and select record on av-grid.** Vanilla G4 / G5 with lazy av-grid grid code, clipboard keys on
   the grid host, read-only after the answer, B22, dev-instance `answer --record`.
4. **US-032 — Remove React and the React-only dependencies; docs.** Delete every React-era file and dependency, the
   eslint React plugins and the JSX config; update `documentation/`, READMEs, `doc/agents-common.md`, the roadmap; record
   sizes.

## Decisions

- **Structure follows Persephone's LogView, without sharing code.** `OutputModel` (entries array + `Map<commandId,
  index>`, per-entry UI state, change events), `OutputListView` (av-grid `MeasuredRowGrid`, one row per entry), an
  entry factory map `command → (entry, context) => EntryView` (the shape of Persephone's `log-entry-view-factories.ts`),
  one `EntryView` per command family, and an `EntryHost` that wraps each entry's `mount` / `update` in try/catch and
  renders the JSON + error fallback. Persephone's `src/renderer/editors/log-view/` is a reference only; no shared
  package is extracted (roadmap "Later", user decision).
- **Unknown commands are ignored.** The factory map is the list of entry commands. A message whose command has no
  factory (and is not one of the view's control commands: `clear`, `ping`, `script.start`, `script.stop`, responses,
  grid-editor messages) is dropped with a `console.debug`, so an old webview's empty-item bug cannot happen here and a
  newer library's `hello` / `off.console.*` (forwarded by an old host) leaves no trace. A message whose `commandId`
  is already shown replaces that entry (text block and progress updates, answered dialogs), as today.
- **No entry cap in the webview.** The React view kept every entry; so does the vanilla one. The 2,000-entry limit is
  the host's agent mirror (`src/agent/panelMirror.ts`) and stays as it is.
- **Follow the output.** As today, each new entry scrolls the list to the end. (Persephone sticks only when already at
  the bottom; changing that is a behavior change outside this phase.)
- **av-grid in the Script UI's start-up load.** The kit (`ui/button.ts`, `popover.ts`, `combo-select.ts`, `menu.ts`)
  and the list (`MeasuredRowGrid`) are av-grid exports, and av-grid is one ES module that Vite puts into one shared
  chunk (70 KB gz) because the grid editor uses all of it. The roadmap's "keep av-grid lazy" was written for the React
  view, which did not otherwise need av-grid; the vanilla Script UI uses av-grid as its widget library, so the shared
  chunk loads at start. The measure is the Script UI's total start-up load, which must fall well below today's
  155.2 KB gz (+102.5 KB later). The `AVGrid` code itself is reached only by grid entries, but it lives in the same
  chunk; no split of av-grid is attempted.
- **Date input: the native `<input type="date">` (roadmap open decision 2).** Both `inline.date` and the `input.date`
  dialog use a native date field (Chromium's own picker, keyboard entry, follows the theme via `color-scheme`), instead
  of react-datepicker (33.9 KB gz on first use) or a hand-written calendar (~200 lines to maintain, keyboard and
  locale handling to get right). Behavior change: the `input.date` dialog shows a date field with a popup picker
  instead of an always-open calendar. If Chromium's picker does not open inside a VS Code webview, US-030 falls back to
  a small month grid and records why.
- **B14: date-only presets are local dates; the reply format does not change.** A preset `"YYYY-MM-DD"` (Python
  `date.isoformat()`) is parsed as a local date (`new Date(y, m - 1, d)`), so users west of UTC see the right day. The
  reply stays what every published library already parses: local midnight of the picked day as `toISOString()`. No
  protocol change, no `PROTOCOL_VERSION` bump.
- **Native context menu on inputs (B21).** No document-wide `contextmenu` handler; text inputs keep Chromium's menu, the
  grids keep av-grid's menu.
- **A stable DOM contract for the test tooling.** Entries and dialogs expose `data-*` attributes (the kit's rule: state
  in `data-type` / `data-*`) that `tools/dev-instance` reads instead of React class names and SVG shapes; each task that
  changes markup updates the tool in the same task and documents the attributes in `tools/dev-instance/README.md`.
- **Script UI grids copy before replying.** av-grid writes edits into row objects; grid input and select record reply
  with copies (`grid-columns.ts` helpers), never the live rows.
- **Delegation.** Plans by Codex on the policy model (session A), implementation by Codex on Luna in a fresh session
  (session B), no commits, no unit tests. Builds, CI steps, repros, compat fixtures and test-instance checks are run by
  Claude (`DEV_INSTANCE=epic9`, CDP 9453, inspector 9454).

- **Outcome of the date decision (US-030).** Chromium's own picker opens inside VS Code webviews, so no month grid was
  written. The picker follows the theme only when `color-scheme` is also set on `<html>` (`theme.css`).
- **B22 (US-031).** The select-record default stays `!Select` (shown and returned as `Select`), so no script sees a
  change; the header search filters and highlights (as the old grid did) and av-grid's column filters are now on.
  `documentation/api.md` was aligned with the code.
- **Grid sizes (US-029, US-031).** Output grid and select record grow with their rows up to 400 px through av-grid's
  `growToHeight` (no hand-computed height, `whiteSpaceY: 0`); grid input keeps its fixed 300 px host, as before.
- **Rendering rules found in verification.** Measured rows nominate an inner element with `align-self: flex-start`
  (av-grid cells are `inline-flex`); the list follows the output for 1 s after each append, because measured heights land
  later; `EntryHost` skips an unchanged message, because the list re-renders every visible row on each append and a
  rebuilt dialog loses focus; `renderUiText` treats `null` like `undefined` (Python and PowerShell send unset fields as
  `null`).
- **Test tooling grew with the view.** `answer` gained `--date` (US-030 plan) and `--select` (Claude), the low-level
  `key Enter` sends a `keyDown` with text so a focused button activates, `eval --cdp` sends CDP input (US-031),
  `answer --record` keeps a stable scroll position and accepts an answered entry that was virtualized away.

## Feature parity checklist

Every command a library (JS, Python, PowerShell, old 1.0.7 / 1.0.1) or the agent `panel` node can send, and the panel
behaviors around them. Walked in the test instance; `[x]` once verified with the vanilla view.

| Command / behavior | Shown as | Vanilla task | Verified |
|---|---|---|---|
| `log.log` / `log.text` / `log.info` / `log.warn` / `log.error` / `log.success` (string) | colored line | US-029 | [x] US-029 |
| `log.*` with styled text (`UiText` parts with styles) | styled spans (`renderUiText`) | US-029 | [x] US-029 |
| `output.text` (text block; same `commandId` updates it in place; open-in-editor button) | text block | US-029 | [x] US-029 |
| `output.progress` (label, value / max, completed; updated in place) | progress row | US-029 | [x] US-029 |
| `output.grid` (columns, `hidden` / `readonly`, open in window) | av-grid | US-029 | [x] US-029 |
| `clear` (script) and the header's Clear | empties the list | US-029 | [x] US-029 |
| `ping` (replayed as a response) | none | US-029 | [x] US-029 |
| `script.start` / `script.stop` (Run / Stop button state) | header | US-029 | [x] US-029 |
| `hello`, `on.console.*`, `off.console.*`, any unknown command | ignored (nothing stored) | US-029 | [x] US-029 |
| `output` / `output.clear` (OutputChannel), `window.grid` / `window.text`, `file.open` / `file.openFolder` / `file.save` / `file.exists` | host only; nothing in the panel | — | [x] `output.*` (PowerShell `demo.ps1`), `window.grid` / `window.text` (Python demos open a grid tab and a text tab); `file.open` / `openFolder` / `save` open OS dialogs (host code unchanged, not walked) |
| `input.buttons` | dialog buttons | US-030 | [x] US-030 |
| `input.confirm` / `inline.confirm` | dialog / inline buttons | US-030 | [x] US-030 |
| `input.text` / `inline.text` (initial text, Enter submits) | text field | US-030 | [x] US-030 |
| `input.checkboxes` | checkboxes + buttons | US-030 | [x] US-030 |
| `input.radioboxes` | radios + buttons | US-030 | [x] US-030 |
| `input.date` / `inline.date` (preset date-only value, B14) | native date field | US-030 | [x] US-030 |
| `inline.select` (options, `labelKey`) | combo select | US-030 | [x] US-030 |
| `file.showOpen` / `file.showOpenFolder` / `file.showSave` | path field + browse + buttons | US-030 | [x] US-030 |
| Answered dialog: disabled, shows the chosen button / result | answered state | US-030 | [x] US-030 |
| Focus, Tab order, Enter-to-submit in every dialog; focus restored after VS Code refocuses the webview | — | US-030 | [x] US-030 (keyboard on text and inline text; the rest by `answer`) |
| `input.grid` (columns or detected from `result`, edit, paste, add / delete rows) | av-grid | US-031 | [x] US-031 |
| `input.selectRecord` (single, multiple via checkboxes, buttons) | av-grid | US-031 | [x] US-031 |
| Agent `panel` node: `push` (log, text, progress, grid, dialog), `read()`, `entries()`, `state`, `clear()`, `dialogResult(id)` | same entries | US-029–031 | [x] US-029–031 (`entries()` and `state` via the host mirror, unchanged) |
| Separate panels (`run --separate`): header title, Run / Stop, Clear | header | US-029 | [x] US-029 |
| Panel hide / show keeps the entries (`retainContextWhenHidden`) | — | US-029 | [x] US-029 |
| Host agent mirror: 2,000-entry limit | host | — (unchanged) | [x] 2,100 pushed lines → `read()` returns the last 2,000 |
| Long logs: 10k-line loop responsive; headless 10,000 messages in the order of 20 ms | — | US-029 | [x] US-029 |
| Old libraries (`tools/repro/compat/`: npm / PyPI 1.0.7, PowerShell 1.0.1) | — | US-031 | [x] US-030, US-031 (confirm, date, select record, grid input) |
| Themes: Dark+, Light+, High Contrast | `--p-*` tokens | every task | [x] US-030 |

## Results

**Sizes** (webview by `06-bundle-sizes.mjs`, gzip -9; before = `8b58b8e`):

| | Before | US-029 | US-030 | US-031 | End (US-032) |
|---|---|---|---|---|---|
| Entry | 4.7 KB | 4.5 | 4.6 | 4.6 | 4.6 KB |
| Script UI start-up load | 155.2 KB (React) + 102.5 KB later | 82.4 | 93.9 | 96.2 | 96.2 KB, nothing later |
| Grid editor load | 86.6 KB | 86.8 | 89.1 | 89.2 | 89.2 KB |
| All webview assets | 269.4 KB gz / 937.1 KB raw, 12 files | 93.4 | 102.7 | 105.1 | 105.1 KB gz / 378.3 KB raw, 7 files |
| VSIX | 323.4 KB, 29 files | | | 157.6 KB, 24 files | 157.7 KB, 24 files |
| Webview lock file / `node_modules` | 289 entries / 165 folders | | | | 177 / 103 |

The Script UI and the grid editor now share one av-grid chunk (the kit, the measured list and the grids), which is why
the grid editor's load moved by 2.6 KB. Runtime dependencies of the webview: 15 → 1 (`av-grid`).

**Long logs.** Headless `03-state-perf.ts`: 10,000 messages 19.2 ms → 2.7–3.6 ms. Test instance
(`09-long-log.mjs`, a 10,000-line `ui.log` loop): `LAST LINE` rendered after 7.0–7.8 s → 2.0–2.9 s; largest frame gap
about 105 ms → 19–49 ms; no long task before or after.

**Code.** `webview-ui/src`: 132 files changed, −12,685 / +2,091 lines. Deleted: `components/`, `controls/` (the old
`AVGrid` and `RenderGrid`), `common/`, `dialogs/`, `theme/` (React parts), `react-root.tsx`,
`tools/repro-webview/05-dep-sizes.mjs`. Added: `webview-ui/src/views/output/`, `ui/date-field.ts`,
`tools/repro-webview/09-long-log.mjs`, `tools/repro/long-log.js`.

**Bugs fixed:** B8 (Script UI), B14, B15/B16 (re-verified on the new grids), B21 (Script UI), B22; the EPIC-003 item
"unknown commands leave empty rows"; EPIC-006's `answer` and the date dialogs; EPIC-007's CDP typing and paste.

Baseline details (measured 2026-12-05): headless 2,000 / 5,000 / 10,000 messages 7.1 / 13.6 / 19.2 ms; in the test
instance the first line appeared after about 270 ms.

## Tasks

| ID | Title | Status |
|---|---|---|
| [US-029](../tasks/US-029-output-view-core/README.md) | Vanilla output view core and display entries | done |
| [US-030](../tasks/US-030-output-inputs/README.md) | Dialog and inline inputs | done |
| [US-031](../tasks/US-031-output-grids/README.md) | Grid input and select record on av-grid | done |
| [US-032](../tasks/US-032-remove-react/README.md) | Remove React and the React-only dependencies; docs | done |

## Found, not in scope

- **PowerShell demo encoding.** Windows PowerShell 5.1 reads the BOM-less UTF-8 demo `show_text.ps1` as ANSI
  (`Elenaâ€™s`); the host already receives the wrong text. Backlog.
- **JS component demos** still need ts-node or explicit `.ts` imports under Node's type stripping (existing backlog
  item); their library paths were checked with scratch scripts instead.
- **`file.open` / `file.openFolder` / `file.save`** open OS dialogs from the host; the host code is unchanged and was not
  walked in this epic.
- **av-grid asks** (roadmap): `MeasuredRowGrid` could report committed height changes, so a host can stay pinned to the
  bottom without a follow window.
