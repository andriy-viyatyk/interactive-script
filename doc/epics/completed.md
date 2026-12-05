# Completed Epics

Completed epics, newest first.

## EPIC-009 — [Script UI output view, framework-free (roadmap phase 8)](EPIC-009.md)

**Completed 2026-12-06.** Planned and implemented by Codex (plans on Terra, implementation on Luna); led, reviewed and
verified by Claude, who also made the fixes found during verification. The last roadmap phase. No version bumps, no
release, nothing pushed or committed (all work staged).

- [x] [US-029: Vanilla output view core and display entries](../tasks/US-029-output-view-core/README.md)
  - `webview-ui/src/views/output/`: `OutputModel`, the list on av-grid's `MeasuredRowGrid`, the entry factory,
    `EntryHost` with a per-entry error fallback, `EntryFrame`.
  - Display entries: logs (styled text), text block, progress, output grid.
  - Unknown commands ignored.
  - `03-state-perf.ts` ported; `09-long-log.mjs` added; the dev-instance tools read a `data-*` DOM contract.
- [x] [US-030: Dialog and inline inputs](../tasks/US-030-output-inputs/README.md)
  - Every non-grid dialog and inline input, with focus / Tab / Enter.
  - The native date field (B14 fixed, reply unchanged). Native context menu on inputs (B21).
  - `answer --date` / `--select`.
- [x] [US-031: Grid input and select record on av-grid](../tasks/US-031-output-grids/README.md)
  - Row identity outside the rows, clipboard keys through the shared `grid-clipboard.ts`, read-only after the answer.
  - B22: `!Select` kept, column filters on.
  - `answer --record` on av-grid; `eval --cdp`.
- [x] [US-032: Remove React and the React-only dependencies; docs](../tasks/US-032-remove-react/README.md)
  - React-era files and 19 dependencies removed (14 runtime, 5 dev); one runtime dependency left (`av-grid`).
  - Repros ported (`01`, `02`, `06`), `05-dep-sizes.mjs` retired.
  - Docs: `documentation/api.md`, `overview.md`, README, `webview-ui/README.md`, `agents-common.md` ("no UI frameworks").

Results:
- **Size.** Script UI start-up 155.2 KB + 102.5 KB later → 96.2 KB gzipped; all webview assets 269.4 → 105.1 KB
  (12 → 7 files); VSIX 323.4 → 157.7 KB (29 → 24 files); webview lock file 289 → 177 packages.
- **Long logs.** Headless 10,000 messages 19.2 → 3 ms; a 10,000-line loop in the test instance 7.0–7.8 s → 2.0–2.9 s,
  largest frame gap about 105 → under 50 ms.

Verified:
- every `ci.yml` step locally (with the `npm ci` installs at the end) and the headless repros;
- the isolated test instance (`epic9`): the JS, Python and PowerShell demos and every Python and PowerShell input
  component to exit code 0, each dialog answered (`answer` and real mouse / keyboard input);
- B14 with the panel in America/Los_Angeles; the old-library compat fixtures plus old-library date, select-record and
  grid-input runs; the agent `panel` node (push, read, clear, `dialogResult`, the 2,000-entry mirror);
- separate panels, hide / show, focus restore;
- Dark Modern, Light+ and High Contrast.

Left open: the epic's "Found, not in scope" (PowerShell demo encoding → backlog; `file.open` / `save` OS dialogs not
walked; one new av-grid ask).

## EPIC-008 — [Remove the graph view (roadmap phase 7)](EPIC-008.md)

**Completed 2026-12-05.** Planned, implemented and verified by Claude without Codex: the removal was mechanical and
small. No version bumps, no release, nothing pushed.

- [x] [US-028: Remove the graph view](../tasks/US-028-remove-graph-view/README.md)
  - Removed: the `*.fg.json` selector, `graphInput` and the `"graph"` view type, GraphView, ForceGraph, the graph
    detection, `color.graph`, the `--p-graph-*` tokens, the graph mock and fixture, and `d3` with `@types/d3`.
  - An `*.fg.json` opens in VS Code's text editor. A graph-shaped `*.grid.json` gets "Not tabular JSON".
  - The review reports mark the graph items as dropped and keep their history.

Results:
- **VSIX** 349.5 → 323.4 KB (32 → 29 files).
- **Webview assets** 294.9 → 269.4 KB gzipped (15 → 12 files). The 139 KB graph view load is gone.

Verified:
- the repo grep (only unrelated hits);
- every `ci.yml` step locally;
- the isolated test instance (`epic8`): an `*.fg.json` opens as text, the grid editor renders the JSON and CSV
  fixtures, and the JS, Python and PowerShell demos run.

## EPIC-007 — [Grid editor on av-grid, framework-free (roadmap phase 6)](EPIC-007.md)

**Completed 2026-12-05.** Planned and implemented by Codex (plans on Terra, implementation on Luna); led, reviewed and
verified by Claude, who also made the fixes found during verification. No version bumps, no release, nothing pushed.

- [x] [US-025: Vanilla grid editor on av-grid](../tasks/US-025-vanilla-grid-editor/README.md)
  - What it is: `webview-ui/src/views/grid-editor/` (model, view, its own CSS), dispatched by `main.ts`.
  - Rows: identity in a `WeakMap`, so a user column `#intrnl-id` round-trips; one save per action (B12).
  - Fixed: B9, B10, B17, B18, B19, B21 for the grid editor.
  - The editor owns its clipboard keys (webview `execCommand` gap).
  - `grid-columns.ts`, and the old grid loads av-grid on demand, so the Script UI does not load the grid.
  - Host: the CRLF echo fixed.
  - Tool: `08-grid-timing.mjs` for 100k timing.
- [x] [US-026: Edit Columns on av-grid](../tasks/US-026-edit-columns/README.md)
  - What it does: JSON-only popover with an inner av-grid: show/hide, key, caption, type, add/delete.
  - Apply: validated before any change; one pass over the rows and one save.
  - B11: one shared `parseGridNumber`.
  - A type change keeps the property's position.
  - Columns without data are marked computed (av-grid `Unknown column`).
- [x] [US-027: Remove the React grid editor; docs](../tasks/US-027-remove-react-grid-editor/README.md)
  - 10 files deleted.
  - `01-display-and-parse.ts` and `03-state-perf.ts` ported.
  - `documentation/grid.md` rewritten (Enter moves down, validation, filters, Edit Columns, the keyboard table).
  - `agents-common.md` and the roadmap (Phase 6 done, av-grid asks, Phase 8 notes) updated.

Results:
- **Bundle.** Grid editor load 157.6 → 87.0 KB gzipped, with no React chunk. Script UI 161.4 → 157.1 KB; it fetches
  av-grid on its first grid copy or paste.
- **100k rows, same timings before and after.** CSV open 849 → 405 ms. JSON range delete 2151 → 1000 ms. Other actions
  stayed at the same level or got faster. JSON edits stay about 1 s: that is the host replacing a 19 MB document; the
  webview blocks for about 60 ms.

Verified:
- every `ci.yml` step locally and the headless repros (01, 02, 03, 04, 07);
- the grid sync repros (0 / 1 / 0) and `window-grid-twice`;
- the parity checklist in EPIC-007, walked in the isolated test instance (`epic7`) with real mouse and keyboard input on
  copies of the fixtures, in Light+, Dark and High Contrast;
- the JS, Python and PowerShell demos, plus select-record, grid-input and the output-grid copy.

Not automatable: column drag reorder (native HTML5 drag). The graph view was not checked: it is removed in the next
phase (user decision).

## EPIC-006 — [Webview foundation (roadmap phase 5)](EPIC-006.md)

**Completed 2026-12-05.** Planned and implemented by Codex (plans on Terra, implementation on Luna); led, reviewed and
verified by Claude. No version bumps, no release, nothing pushed.

- [x] [US-021: av-grid dependency and `theme.css`](../tasks/US-021-av-grid-theme/README.md) — `av-grid` 2.14.1;
  `webview-ui/src/theme.css` with the `--p-*` token table per theme kind (`:root` default, light family after dark for
  high-contrast light), `--p-info`, editor-font tokens, high-contrast focus outline and grid selection border;
  `theme/color.ts` reads the tokens, which fixes B13 (Light+ header and borders).
- [x] [US-022: `grid-data.ts`: one content pipeline and one column inference](../tasks/US-022-grid-data/README.md) —
  `parse` / `serialize`, strict-quote check over av-grid's CSV reader, unique headers, id allocator, one column
  inference for the grid editor and the three Script UI grids (B15, B16, B20), helpers for two av-grid gaps;
  `csv-parse` / `csv-stringify` removed; `02-csv.ts`, `04-grid-model.ts` ported, `07-grid-data.ts` added to CI;
  `answer --record` in `tools/dev-instance` fixed.
- [x] [US-023: Dead dependencies and dead code](../tasks/US-023-dead-dependencies/README.md) — `moment`, `tinycolor2`,
  `uuid` gone; "Copy formatted" HTML by an escaped string template (`<td>` data cells), no `react-dom/server`; R8 dead
  code removed. Grid editor load 224.9 → 154.1 KB gzipped.
- [x] [US-024: Vanilla kit and entry dispatcher](../tasks/US-024-vanilla-kit/README.md) — `webview-ui/src/ui/` (View,
  `h`, 34 icons, `renderUiText`, Button/IconButton, TextField, TextArea, Checkbox, Radio, ComboSelect, Menu, Popover,
  spinner; dev-only gallery); vanilla `main.ts` with a per-view dispatch table that lazy-loads `react-root.tsx`; entry
  112.7 → 5.1 KB gzipped; `06-bundle-sizes.mjs` labels views `react` / `vanilla`.

Verified with every `ci.yml` step locally, the headless webview repros, and the isolated test instance (`epic6`): the
grid editor on JSON and CSV fixtures (edit, add, delete, undo, CSV options, outside changes, errors), the graph view,
the JS, Python and PowerShell demos, select-record and grid-input dialogs, copy menus (text and HTML), focus restore,
in Default Dark Modern, Default Light+ and Default High Contrast; the kit gallery in dark, light and high contrast.
Left open: the epic's "Found, not in scope".

## EPIC-005 — [Agent and board access (roadmap phase 9)](EPIC-005.md)

**Completed 2026-12-05.** Planned and implemented by Codex (plans on Terra, implementation on Luna); led, reviewed and
verified by Claude. No version bumps, no release, nothing pushed. The first real CI run (`c38ede2`) was green; no fix
task was needed.

- [x] [US-019: `interactiveScript.call` command and the `panel` node](../tasks/US-019-agent-call-panel/README.md) —
  `ai-vision` 1.5.1 bundled into `out/extension.js` (`tsconfig` `module: Node16`); command contributed but hidden from
  the palette, activation on `onStartupFinished`; adapter with JSON result envelope, input limits, the
  `interactiveScript.agentAccess` setting (default on, application scope) and a trust check that also classifies inline
  calls; `panel` node (`show`, `push`, `clear`, `read`, `entries`, `state`, `dialogResult`) over a host-side mirror of
  the bottom panel; agent dialog replies never reach a running script; `tools/dev-instance start --extension <dir>`
  and `--restricted`.
- [x] [US-020: `scripts` and `grid` nodes, guide](../tasks/US-020-agent-scripts-grid/README.md) — `scripts.run`
  (workspace `.js/.ts/.py/.ps1` only, realpath-checked, `busy`, `unsavedChanges`, `Started by an agent:` line),
  `scripts.stop(file?)`, `scripts.list` with `startedBy`; launch outcome settles on spawn or error; `grid.open` and
  `grid.show(rows, { title })`; `guides["overview"]` and `guides["entries"]`.

Verified in the isolated test instance (`epic5`) through `exthost-eval` and through vscode-persephone-boards'
`commands.execute` (its development hook), including the roadmap "Done when" flow; Restricted Mode in the development
host (adapter refusal) and with the installed VSIX (command not found); all local CI steps; the installed VSIX running
the Python demo through `scripts.run`. User docs: `documentation/agent-access.md`, settings, README. Left open: the
epic's "Found, not in scope" (`window.grid` columns, demo imports under native stripping → backlog) and the
cross-repo follow-ups for vscode-persephone-boards (roadmap Phase 9).

## EPIC-004 — [Tooling and CI (roadmap phase 4)](EPIC-004.md)

**Completed 2026-12-05.** Planned and implemented by Codex (plans on Terra, implementation on Luna); led, reviewed and
verified by Claude. No version bumps, no release, nothing pushed.

- [x] [US-016: Repro and test-instance tooling](../tasks/US-016-repro-tooling/README.md) — `e2e.js` exits 1 on
  timeout (and stops the child) and 2 on usage errors; `tools/dev-instance/index.mjs` gains `open`, `run [--separate]`,
  `panel [--tail N] [--json]`, `answer` (buttons, contenteditable text, checkboxes, radio, select-record),
  `script-stop` and `exthost-eval`, each waiting for its effect; `vs.mjs` / `exthost.mjs` are wrappers. The JS,
  Python and PowerShell demos were driven end to end with them.
- [x] [US-017: Packaging: `@vscode/vsce`, esbuild bundle, no `uuid`](../tasks/US-017-bundle-and-vsce/README.md) —
  one `out/extension.js` bundle (Node 16 target), `@vscode/vsce` 2.32 with `--no-dependencies`, no `activationEvents`;
  `uuid` replaced by `crypto.randomUUID()` (`shared/randomUUID.ts` with a Node fallback registered by the host and
  the JS library); VSIX 280 files / 492 KB → 26 files / 350 KB; the installed VSIX runs all three demos;
  `start --vsix` installs a VSIX into the isolated profile.
- [x] [US-018: CI workflow](../tasks/US-018-ci-workflow/README.md) — `.github/workflows/ci.yml` on every push, PR and
  manual dispatch (`windows-latest`, Node 24): `npm ci` ×3, compile, webview build and lint (the 7 `view.tsx` errors
  fixed, type-only), JS and Python builds, protocol check, `js-lifetime.mjs`, `ps-parity.mjs`, `tools/repro/ci.mjs`,
  two webview repros, VSIX artifact; never publishes. `build-extension.yml` removed; publishers use `npm ci`.

Verified by running every CI step locally in order, `actionlint`, the compat fixtures (npm/PyPI 1.0.7, PowerShell
1.0.1), the ported extension-host repros against the installed bundle, and the demos in the isolated VS Code test
instance (each task's "Verification" section). Left open: the epic's "Found, not in scope" (select-record untested,
stale `.jslib` → backlog, `@vscode/vsce` 3.x → backlog, first real CI run after the push).

## EPIC-003 — [Protocol and libraries (roadmap phase 3)](EPIC-003.md)

**Completed 2026-12-05.** Planned and implemented by Codex (plans on Terra, implementation on Luna); led, reviewed and
verified by Claude. No version bumps and no release.

- [x] [US-012: JS library: native ESM default import, script lifetime, `completeWhenPromise`](../tasks/US-012-js-module-and-lifetime/README.md)
  — `module.exports` is the `ui` object (default and named imports work under ts-node, native Node `.ts`/`.mjs` and
  `require`); stdin is unref'd when no request or subscription is pending, so scripts end after their last line;
  `demo/index.ts` runs on plain Node 24 to exit 0; `conpleteWhenPromise` kept as a deprecated alias.
- [x] [US-013: Library parity; table-driven PowerShell](../tasks/US-013-library-parity/README.md) — the PowerShell
  file is one table (1,288 → 262 lines) with an identical command stream for every pre-epic member; PowerShell gains
  `clear`, `output_append`/`output_clear` and styled log text; Python `show.text_block` returns an updatable
  `TextBlock` and `ui.ping()` exists. No PowerShell console redirection (synchronous library, documented).
- [x] [US-014: Protocol version handshake (`hello`) and compatibility doc](../tasks/US-014-protocol-handshake/README.md)
  — `shared/protocol.ts` (`PROTOCOL_VERSION = 2`), one-way `hello` from each library before its first command, one
  panel warning for a newer library, `tools/protocol-check.mjs`, `documentation/compatibility.md` rewritten around
  the handshake (old matrix kept frozen).
- [x] [US-015: Console redirection: `off.console.*` and the callback guard](../tasks/US-015-console-unsubscribe/README.md)
  — `unsubscribe()` sends `off.console.log/error` with the subscription's id and output returns to the panel; output
  written inside a callback goes to the panel instead of looping (87,075 callbacks → 1). E12.

Verified with the repro scripts (new: `tools/repro/js-lifetime.mjs`, `ps-parity/`, `hello-newer.js`,
`js-console-lifecycle.js`, `py-console-unsubscribe.py`), the published npm/PyPI 1.0.7 and PowerShell 1.0.1 libraries
(`tools/repro/compat/`), and all demos in the isolated VS Code test instance (each task's "Verification" section).
Left open: the epic's "Found, not in scope" (stderr ordering → backlog, unknown commands in the webview → phase 8,
repro tooling → phase 4; PowerShell 7 and a new library on an old extension not tested).

## EPIC-002 — [Extension host refactoring (roadmap phase 2)](EPIC-002.md)

**Completed 2026-12-05.** Planned and implemented by Codex (plans on the policy model, implementation on Luna); led,
reviewed and verified by Claude. No version bumps and no release.

- [x] [US-008: Process-launch module](../tasks/US-008-process-launch/README.md) — no shell (`report%OS%.js` and
  `a&b (copy).js` run literally), project-local ts-node → PATH ts-node → native Node type stripping, `pwsh` →
  `powershell.exe`, one validated `cmd.exe` wrapper for batch runtimes, workspace folder of the script as cwd, Python
  environments API, clear launch errors, stdin errors logged. E9, E10, E14, E17.
- [x] [US-009: `BaseView` lifecycle, run before the panel exists, one command-handler map](../tasks/US-009-view-lifecycle/README.md)
  — hide/show/hide then run works, Run Script opens the panel on a fresh window, unsaved edits are saved and run,
  `view.ready` reaches the grid's base class, `src/utils/hostCommands.ts`. E7, E8, E19.
- [x] [US-010: Grid editor sync by content](../tasks/US-010-grid-sync/README.md) — echoes 1/2/2 → 0/1/0 (webview
  edit / outside edit / save), two editors on one file stay in sync, `Report-2.grid.json` for a second
  `window.showGrid`, file name as tab title. E5, E13, E16.
- [x] [US-011: Webview CSP and resource roots; document sent after `view-ready`](../tasks/US-011-webview-hardening/README.md)
  — nonce CSP on every webview (`eval` blocked), `media/` as the only resource root, `script.start` only for a separate
  panel's own file, a 100k-row grid opens with an 88 KB webview document. E20.

Verified with the repro scripts, the JS/Python/PowerShell demos and the isolated VS Code test instance (each task's
"Verification" section). Left open: the epic's "Found, not in scope" (JS library default import under native Node →
phase 3; PowerShell 7, the Python environments API and a real multi-root workspace not tested).

## EPIC-001 — [Patch release (roadmap phase 1)](EPIC-001.md)

**Completed 2026-12-05.** Planned and implemented by Codex (plans on Terra, implementation on Luna); led, reviewed and
verified by Claude. No version bumps and no release: everything ships once at the end of the roadmap.

- [x] [US-002: Line reader for script output; PowerShell writes one command per line](../tasks/US-002-line-reader/README.md)
  — UTF-8 across chunks, one parse per line, idle flush so old PowerShell copies keep working, finish shortly after
  `exit` when a grandchild holds the pipes. E2, E6, E15.
- [x] [US-003: Stop ends the script; UTF-8 and unbuffered Python/PowerShell I/O](../tasks/US-003-stop-and-encoding/README.md)
  — `taskkill /T /F` on Stop and panel close; Python UTF-8 and unbuffered; Python library raises `EOFError` on stdin
  EOF; PowerShell console I/O in UTF-8. E1, E3, E11.
- [x] [US-004: Python package installs and declares itself correctly](../tasks/US-004-python-package-metadata/README.md)
  — no `dateutil` (daylight-saving-correct `astimezone()`), `requires-python >=3.9`, ISC license file. E4, E18.
- [x] [US-005: Grid editor data-loss fixes (B1–B6)](../tasks/US-005-grid-data-loss/README.md) — current text on option
  changes, lenient CSV, format from file type, columns recomputed, monotonic row ids, non-tabular JSON refused.
- [x] [US-006: Zero is displayed; long logs and big pastes stay fast (B7, B8)](../tasks/US-006-zero-and-state-perf/README.md)
  — 10,000 messages 38 s → 20 ms; a 10×20 paste near the end of 50,000 rows 7.6 s → 40 ms (model path).
- [x] [US-007: Packaging and release workflows](../tasks/US-007-packaging-release/README.md) — VS Code ≥ 1.74,
  `.vscodeignore` (0 maps, no dev files), tags `ext-v*` / `js-v*` / `py-v*`, PyPI trusted publishing, prerequisites docs.

Verified with the repro scripts, the demos and the isolated VS Code test instance (each task's "Verification"
section). Left open: the epic's "Found, not in scope" (PowerShell 7, Python 3.9 runtime and VS Code 1.74 not tested;
PyPI trusted-publisher registration needed before the final release).

