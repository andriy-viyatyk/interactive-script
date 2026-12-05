# EPIC-002: Extension host refactoring (roadmap phase 2)

**Status:** completed 2026-12-05 · **Started:** 2026-12-05 · **Roadmap:** [Phase 2 — Extension host refactoring](../roadmap.md#phase-2--extension-host-refactoring)

## Goal

Make the extension host robust by structure instead of patching each symptom: one module decides how a script is
launched (no shell), the view lifecycle survives hide/show and runs before the panel exists, the grid editor syncs by
content instead of a one-shot flag, and the webviews get a Content Security Policy and no longer carry the whole
document inside their HTML.

## Scope

| Roadmap item | Source ([extension-and-libs.md](../reviews/extension-and-libs.md)) | Task |
|---|---|---|
| Refactoring **B** — process-launch module | bugs 9, 10, 14, 17; structural for 1, 3, 11; §2 B (Python environments API) | US-008 |
| Refactoring **D** — `BaseView` lifecycle and message dispatch | bugs 7, 8 (a and b), 19; §2 D | US-009 |
| Refactoring **E** — grid editor sync | bugs 5, 13, 16; §2 E (validated full-document range); the `skipDocumentChange` race | US-010 |
| Webview hardening + document after `view-ready` | bug 20; roadmap phase 2 "Do not embed the whole document" | US-011 |

Out of scope (later phases): the protocol handshake and library parity (C, phase 3), `@vscode/vsce`, esbuild and
`uuid` removal (F, phase 4), CI (G), and every webview migration step. The webview changes in US-011 are the minimum
needed to receive the document by message; no new React code.

## Task breakdown

The tasks run in this order because they share files: US-008 owns `RunningProcess.ts` spawn/kill code; US-009 then
changes `BaseView`, `CodeRunner` and the command dispatch in `RunningProcess`; US-010 and US-011 both change
`GridView.ts` (sync first, then how the document reaches the webview).

1. **US-008 — Process-launch module (B).** A module that returns `{ executable, args, env, cwd }` per language and
   spawns without a shell; `.cmd` shims resolved on Windows; TypeScript runner chain; `pwsh` → `powershell.exe`
   fallback; Python environment variables; the script's own workspace folder as `cwd`; kill-tree; a clear message when
   the runtime is missing; an `error` listener on stdin; Python path from the Python extension's environments API with
   the script URI. Repro: `e2e.js "tools/repro/odd names/report%OS%.js"`, `NO_SHIM=1 e2e.js
   powershell_demo/components/text.ps1`, `stop-kill.js`, `js-console-loop.js` (no `write EOF`), the demos.
2. **US-009 — `BaseView` lifecycle and one command-handler map (D).** Prototype methods, lifecycle reset on every
   `resolveWebviewView`, `runFile` opens the view and awaits `whenReady`, unsaved edits saved before run, one handler
   map for the commands both the webview and the script can send. Repro: `view-toggle.js` / hide-show-hide then
   `raw-confirm.js`; Run Script on a fresh instance before the panel was opened; the unsaved-edit case.
3. **US-010 — Grid editor sync (E).** Echo suppression by content (and `contentChanges.length === 0`), a validated
   full-document range, a free untitled name for a second `window.showGrid` with the same title, file name as tab
   title. Repro: `grid-count.mjs` with `grid-webview-edit.mjs` / `grid-edit.js` / `grid-save.js`,
   `window-grid-twice.js`.
4. **US-011 — Webview hardening; the document is sent after `view-ready`.** Nonce/`cspSource` CSP on every webview,
   `localResourceRoots: [media]` everywhere, `script.start` accepted only for the panel's own file, and the grid/graph
   document delivered by message after `view.ready` instead of inside `window.appInput`. Verify: no CSP warning in
   `exthost.log`, the grid/CSV/graph fixtures and all demos render, a 100k-row grid file opens.

## Decisions

- **TypeScript runner order (bug 9).** 1) a project-local `ts-node` found in `node_modules` walking up from the
  script's folder to its workspace folder; 2) `ts-node` on `PATH` (today's behavior, so existing setups do not
  change); 3) plain `node` when its version strips types by default (≥ 22.18 or ≥ 23.6); 4) otherwise a clear error
  in the panel that names the options. `tsNodeArgs` applies to ts-node; `nodeArgs` applies when `node` runs the `.ts`
  file. Global `ts-node` stays ahead of `node` because Node's type stripping does not support every TypeScript feature
  (enums, namespaces, parameter properties) and must not silently change a working setup.
- **PowerShell (bug 9).** `pwsh` on `PATH`, then `powershell.exe` on Windows, else a clear error.
- **No shell (bug 10).** `spawn(executable, args, { shell: false })` for every language. Windows `.cmd`/`.bat` shims
  cannot be spawned without a shell (Node ≥ 18.20.2), so a resolved `ts-node.cmd` is replaced by running its package's
  `bin` entry with `node`. Any other batch executable (a ts-node shim without a resolvable entry, a pyenv-win
  `python.bat`, a PATH `pwsh.cmd`) goes through one explicit `cmd.exe /d /s /v:off /c` wrapper that refuses
  arguments containing `%`, `!`, `"` or cmd metacharacters with a message (never expands them). Details in US-008.
- **Working directory (bug 17).** `workingDirectory: "workspace"` (the default) uses the workspace folder that
  contains the script, else the script's own folder (not the first workspace folder, which was arbitrary for a script
  outside the workspace).
- **Python interpreter (§2 B).** The Python extension's environments API
  (`environments.getActiveEnvironmentPath(scriptUri)` → `resolveEnvironment`), then the deprecated
  `settings.getExecutionDetails(scriptUri)`, then `manualPythonPath` / `python`. `pythonPathSource: "manual"` keeps
  skipping the extension.
- **Save before run (bug 8b).** A dirty script document is saved before it runs, as VS Code's own "Run Python File"
  does. No new setting. An untitled document cannot run (no file on disk); the existing "not a script file" message
  covers it.
- **Run before the panel exists (bug 8a).** `runFile` executes `interactiveScript.bottomPanel.focus` when there is no
  live output view and awaits that view's `whenReady` (with a timeout and a message if it never resolves).
- **Shared command handling (D).** One handler map for the commands both sides may send (`window.grid`,
  `window.text`, `file.open`, `file.save`, `file.openFolder`, `file.exists`); `view.ready`/`script.start` stay
  webview-only and `on.console*`/`output.*` stay script-only.
- **Grid echo suppression (E).** Content comparison, not `document.version`: the host remembers the last text it
  received from or sent to the webview and skips a document change whose text equals it, and ignores events with no
  content changes (dirty-state and save events).
- **Second `window.showGrid` with the same title (bug 5).** A free name (`Report-2.grid.json`, …) so the earlier grid,
  which the user may have edited, is kept. An untitled document that was closed frees its name.
- **CSP.** `default-src 'none'`; scripts only from the webview's `cspSource` plus a per-load nonce for the entry tag;
  styles from `cspSource` plus `'unsafe-inline'` (Emotion injects style tags until phase 8 removes it); images and
  fonts from `cspSource` and `data:`. Exact policy in US-011.
- **Document delivery.** `window.appInput` keeps only small metadata (view type, title, file path). The grid/graph
  document text is posted after `view.ready` with the existing `gridEditor.changed` message. A framework-free
  bootstrap in the webview entry receives it before React mounts and parses JSON once to choose graph or grid (a
  graph-shaped `*.grid.json` stays a graph, as before); the grid parses the text again with its own parser (an
  accepted second parse, since phase 6 replaces this webview).
- **Settings scope.** The seven `interactiveScript.*` settings are `"scope": "resource"`, since the launch module
  reads them per script (per-folder values in multi-root workspaces). Window-scoped settings already accepted
  workspace values, so this adds no exposure.
- **Stdin errors.** A reply that reaches a script which closed stdin or exited is logged once to the extension-host
  console, never shown in the panel.
- **Delegation.** Plans by Codex (policy model; Terra for US-008/US-010, Luna for US-009/US-011), implementation by
  Codex on Luna. Codex's sandbox cannot spawn processes or run Vite, so every runtime check, the webview build and all
  test-instance checks were run by Claude; review fixes made by Claude are listed in each task's notes.

## Tasks

| ID | Title | Status |
|---|---|---|
| [US-008](../tasks/US-008-process-launch/README.md) | Process-launch module (no shell, runtime fallbacks, workspace cwd, Python environments API) | done |
| [US-009](../tasks/US-009-view-lifecycle/README.md) | `BaseView` lifecycle, run before the panel exists, one command-handler map | done |
| [US-010](../tasks/US-010-grid-sync/README.md) | Grid editor sync by content; unique untitled grids; file name as tab title | done |
| [US-011](../tasks/US-011-webview-hardening/README.md) | Webview CSP and resource roots; document sent after `view-ready` | done |

## Found, not in scope

- **JS library under native Node TypeScript.** `import ui from "interactive-script-js"` in a `.ts` file run by plain
  `node` (type stripping, ESM) yields the CommonJS exports object, because the library sets only `exports.default`;
  `demo/index.ts` therefore needs ts-node. Documented in `installation.md` (workaround `pkg.default`); added to roadmap
  phase 3.
- **A JS-library script keeps running after its last line**: the library's stdin reader keeps Node alive, so scripts
  end only by `process.exit` or Stop (the demos exit explicitly). Existing behavior; consider in phase 3.
- Node prints `MODULE_TYPELESS_PACKAGE_JSON` on stderr for a `.ts` file with `import` syntax in a package without
  `"type"` (shown in red in the panel). Node's behavior; documented in `installation.md`.
- One "webview without a content security policy" warning per extension-host start remains, logged at activation;
  every document the extension sets has the policy, and re-resolving or opening webviews adds none. Most likely VS
  Code's empty placeholder document of the restored bottom panel (US-011 verification).
- Tooling: `tools/repro/vs.mjs` documents a `wv` command that it does not implement (use
  `tools/dev-instance/index.mjs eval --target <webview id>`), and its `palette` command can pick a recently used
  command with a longer name ("Run Script" ran "Run Script Separate" once); `exthost.mjs`-driven
  `executeCommand` is reliable. `grid-count.mjs` and `grid-webview-edit.mjs` now honor `DEV_CDP_PORT`.
- Not verified: PowerShell 7 (`pwsh` not installed; Windows PowerShell 5.1 fallback and the `pwsh.cmd` batch path
  were tested), a real global npm `ts-node.cmd` (a fake project-local package was tested), the Python extension's
  environments API (not installed in the test instance; the `python` fallback was tested), a real multi-root
  workspace (cwd rule tested for in-workspace and outside scripts), a failing `applyEdit` or save.

## Upstream asks

*(none yet)*
