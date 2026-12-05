# US-016: Repro and test-instance tooling

**Epic:** [EPIC-004 — Tooling and CI](../../epics/EPIC-004.md) · **Status:** completed 2026-12-05 · **Roadmap:** [Phase 4](../../roadmap.md#phase-4--tooling-and-ci)

## Goal

Make the host repro fail on timeout and expose dependable, chainable commands for driving the isolated VS Code instance. This addresses the repro-tooling findings in [EPIC-003](../../epics/EPIC-003.md#found-not-in-scope), not a numbered review bug; the relevant background is [extension and libraries review](../../reviews/extension-and-libs.md) E7/E8/E13 and its repro-tools introduction. The timeout repro is `tools/repro/long-running.js`. No product test API, React changes, unit tests, or test framework.

## Background

`tools/repro/e2e.js` uses `harness.js` and `RunningProcess.run(file)`; the latter has no arguments parameter. It prints messages, sends `REPLY` to inputs if set, and calls `finish()` after `script.stop` or timeout. Both paths currently force exit 0. `HELLO_MODE`, `REPLY`, `BUSY`, and `LEGACY_SHIM` are inherited environment variables; keep them. This harness reports host messages and does not prove the child's exit code or the content of the UI by exit status alone.

The existing `tools/dev-instance/index.mjs` dispatches start/stop/restart/status/screenshot/eval/logs; `config.mjs` supplies instance paths, ports and `parseArgs`, `cdp.mjs` supplies target discovery, WebSocket and inspector evaluation, and `eval.mjs` evaluates the workbench or a selected URL target. Node 22 is required. `vs.mjs` provides palette, open, key, click, rclick, type, eval and notifications, using fixed sleeps; its advertised `wv` is not actually implemented. `exthost.mjs` evaluates in the inspector but prints exceptions as successful output. US-012–015 verification used scratch host expressions and CDP to run demos and interact with dialogs; these commands replace that repetitive work.

`src/code-runner/activateCodeRunner.ts` registers `interactiveScript.runScript` and `interactiveScript.runScriptSeparate` with **zero-argument** callbacks using `vscode.window.activeTextEditor`; passing a URI is ignored. They call asynchronous `CodeRunner.runFile` without returning its promise. `interactiveScript.stopScript` calls `CodeRunner.stop`, which targets only the bottom panel. Separate output has its own header button (`OutputView.tsx`, tooltip `Stop` while running). `RunningProcess.ts` sends `script.start` before spawn, logs completion including `exit code`, then sends `script.stop`; a start is not proof of successful child execution. A separate panel's `.output-header` contains a file-path-titled element and a Stop/Run button. `Button.tsx` consumes the `title` prop for a tooltip, so the button has no `title` attribute; identify the first header button and distinguish its Stop/Run SVG from `theme/icons.tsx`. The bottom panel has no such header. `OutputItemList` uses virtualized `RenderGrid`: the DOM contains rendered rows, not necessarily the whole history. This matters for both panel reads and finding old dialogs.

The extension's current package `main` is `./out/src/extension.js`; US-017 changes it to `./out/extension.js`. Internal `out/src/...` module identities are not a supported interface. `state.js`, `view-toggle.js`, `grid-open.js`, and `window-grid-twice.js` inspect internals and remain US-017's individual migration decisions; this task must not introduce such dependencies.

## Implementation Plan

- [x] **`tools/repro/e2e.js`:** validate `process.argv.slice(2)` before resolving a path or starting a child: exactly one script and optional positive finite integer timeout in milliseconds; reject missing, malformed, zero, negative and additional arguments with `Usage: node tools/repro/e2e.js <script> [timeoutMs]` on stderr and exit 2. Timeout default remains 20000. Do not silently accept script arguments; pass input using environment variables instead. Make completion idempotent, preserve the message flush and 50 ms stop delay, and return 1 for timeout and 0 for normal `script.stop` (do not claim that 0 is a child-success assertion). Clear the timer once and prevent a later stop from overriding the timeout. Before → after:

  ```js
  // Before
  const t = setTimeout(() => { console.log("TIMEOUT"); finish(); }, timeout);
  function finish() { /* print messages */ process.exit(0); }
  // After (keep the existing printing in finish)
  const t = setTimeout(() => { console.log("TIMEOUT"); finish(1); }, timeout);
  let finished = false;
  function finish(code = 0) {
    if (finished) return;
    finished = true;
    clearTimeout(t);
    // print remaining messages and unprocessedLine, as before
    process.exit(code);
  }
  ```

  Parse and validate before this code. Keep cleanup/termination behavior bounded on timeout, including the child process; use the existing `rp.stop()` if needed before exit and prevent its `script.stop` callback from turning failure into success. Preserve output flushing and avoid an orphaned long-running child.

- [x] **Caller audit and migration:** the repository search `rg -n 'e2e\.js|vs\.mjs|exthost\.mjs' doc tools` found no executable caller of `e2e.js` passing a script argument: review E2/E3/E4/E9/E10/E12, US-002/003/004/007/008/012/013/014/015 and `tools/repro/compat/README.md` use script plus at most numeric timeout. `hello-newer.js` already selects input with `HELLO_MODE`; compat uses `REPLY`. Keep those invocations; do not interpret the timeout as a script argument. Completed task documents are history and must not be edited, including their statements about the old exit status. Update the compat README to explain timeout and usage failures, exit 0's limits, and environment-variable input. Check all matches again during implementation for newly added callers; adapt any active caller that depends on timeout returning 0 or tries to pass script arguments.

- [x] **CLI contract in `tools/dev-instance/index.mjs`:** add dispatch and usage for these commands, implemented in small `.mjs` modules using `config.mjs`, `cdp.mjs`, and `eval.mjs`:

  ```text
  open <file> [--timeout <seconds>]
  run <file> [--separate] [--timeout <seconds>]
  panel [--separate <file>] [--tail <N>] [--json] [--timeout <seconds>]
  answer --button <label> [--text <text>] [--check <label>=<on|off>]... [--radio <label>] [--record <cell-text>] [--separate <file>] [--timeout <seconds>]
  script-stop [--separate <file>] [--timeout <seconds>]
  exthost-eval '<js>' [--json] [--timeout <seconds>]
  ```

  Default timeout 20 seconds, positive finite number; `--tail` takes a positive integer. All paths resolve against the caller's cwd and are passed as JSON-escaped values, never interpolated as executable text or built into a shell command. Reject unknown flags, duplicates except repeatable `--check`, missing values, extra positionals, conflicting operations and invalid values with usage exit 2. Add a `UsageError` caught separately in `index.mjs`; runtime, ambiguous matches, unavailable target, inspector exception and timeout exit 1. Existing commands and their exit behavior remain compatible. Default output is readable text; `panel --json` returns `{ rows: string[], target }` and `exthost-eval --json` returns the serialized result; document `undefined` explicitly. Never print success until the observed postcondition holds. Close every CDP connection in `finally` and apply an overall deadline, including discovery and CDP calls.

- [x] **Host API and open/run:** add an inspector helper in `cdp.mjs` with `awaitPromise: true`, `returnByValue: true`, `includeCommandLineAPI: true`, and explicit `exceptionDetails` handling; preserve `evalInExtHost` callers such as readiness probes. Resolve the extension main via the repo's `package.json` `main` and the extension path, normalize real paths/case on Windows, locate that exact main module in `require.cache` after activation, and use `mainModule.constructor._load('vscode', mainModule)`; do not match `out/src` submodules. If main is not loaded, use the workbench to activate the extension first, then retry boundedly; fail clearly if missing or ambiguous. Alternatively use workbench UI for the whole operation if loading the main module proves unavailable, retaining the same postconditions. Use `vscode.workspace.openTextDocument(vscode.Uri.file(path))`, `vscode.window.showTextDocument`, and verify `activeTextEditor.document.uri.fsPath` is the requested file before returning from `open`. For `run`, open first, then execute the appropriate registered command without a URI. Before → after:

  ```js
  // Before: scratch helper opens via quick open and sleeps, then palette + sleep.
  // After, in an inspector async expression using the extension main as parent:
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  await vscode.window.showTextDocument(doc);
  await vscode.commands.executeCommand(separate ? 'interactiveScript.runScriptSeparate' : 'interactiveScript.runScript');
  // Poll the selected panel for evidence of this invocation, bounded by deadline.
  ```

  Since the command does not await `runFile`, watch for a **new** start effect rather than command resolution. For separate output identify the new panel by file path and Stop header. For bottom output capture a pre-run row count and last-row text baseline; wait for either the `Stop Script` action to appear in the workbench DOM inside the `interactiveScript.bottomPanel` view title bar (match its aria-label or title) or new output rows compared with that baseline, covering a script that already ended. `package.json` shows that `interactiveScript.scriptRunning` displays this action and hides `Run Script`. If neither effect appears, time out; stale rows are not evidence. `run` waits for start, not completion.

- [x] **Target discovery and panel read:** enumerate `vscode-webview://` iframe targets, evaluate the document of each, and identify Script UI via its rendered output structure; select bottom vs separate by `.output-header` and exact header path. Do not use the first arbitrary webview (grid/graph may be open); fail on multiple matches or stale/detached targets, and retry boundedly during creation. Use `.output-item` elements and `innerText`; exclude header controls. By default scroll the `RenderGrid` viewport top to bottom, collect rendered rows in order, deduplicate overlaps by row index or `top` offset, and restore the original scroll position in `finally`. Identical text in different rows must remain distinct. Fail if row geometry cannot be read. `--tail N` is the cheap path: start at the bottom, scroll upward only as needed to collect the last N rows, and restore scroll. JSON `{ rows: string[], target }` is a DOM text snapshot, not protocol entries. Inspect the actual `RenderGrid` scroll container and row attributes before implementing.

- [x] **Answer:** within the chosen panel, find the current unanswered dialog by enabled controls in the most recent rendered `.output-item`, not Emotion-generated class names or `active` props (those are CSS styling, not DOM attributes). `CommandButtonsView` has `.this-buttons` and `.dialog-buttons-container`; confirm is `.command-confirm`, text `.command-text-input`, checkbox `.dialog-checkboxes`, radio `.dialog-radioboxes`; each has `.dialog-buttons button`. Select-record's root has no stable class: identify an item containing `.command-grid-view` and `.dialog-buttons` with an enabled submit, and disambiguate from grid input. Completed controls stay rendered but are disabled. Wait for a unique enabled dialog; exact trimmed visible label matching is required, with no match/duplicates failing. Capture the dialog element identity before submit and poll until its submit controls become disabled or that specific item disappears; a subsequent dialog can appear immediately and must not be mistaken for failure.

  `CommandTextInput` renders `.text-area-field[contenteditable]` (the class is on the editable element itself) (`TextAreaField` uses `role="textarea"` and `contentEditable="plaintext-only"`); focus, select all with CDP keyboard events and use `Input.insertText` so React's input handler receives genuine input. Also support ordinary `input`/`textarea` the same way. Verify the resulting text before submit; include Unicode, spaces, empty string and multiline. Checkbox and radio choices are **buttons**, not native inputs: `.checkboxes-container button` / `.radioboxes-container button`, with SVG icons denoting state. Determine checked/unchecked from actual icon markup in `theme/icons`, read before clicking, change only if necessary and verify after React rerender; fail if state cannot be distinguished. Select-record uses `AVGrid` `.command-grid-view`, with single row click or multi-select checkbox; locate an exact cell text uniquely within the rendered row and use its row/selection control, then verify selection and enabled submit. Scroll/search if the record is virtualized; fail rather than select an ambiguous row. Finally click the uniquely matching enabled `.dialog-buttons button`; respect required/disabled buttons. Use real CDP mouse/keyboard input or DOM click with React events, never mutate React state or inject protocol replies. `--check` may repeat; validate `label=on/off` using the last `=`. `--radio`/`--record` require matching dialog types. Return only after this dialog closes as defined above.

- [x] **Stop:** for bottom panel observe the workbench view-title `Stop Script` action, execute `interactiveScript.stopScript`, and wait for that action to disappear. For separate select the exact panel, verify the first `.output-header button` has the Stop SVG, click it, and wait for the Run SVG. Fail on no running process, ambiguity, timeout or disappearing inspector. Do not use the bottom stop command for a separate panel. Check with `long-running.js` that the process really terminates; note `script.stop` can precede OS child termination, so wait for process termination evidence in the acceptance check.

- [x] **Fold old helpers without breaking historical callers:** retain `tools/repro/vs.mjs` and `exthost.mjs` as thin compatibility wrappers delegating to shared dev-instance functions, preserving palette/open/key/click/rclick/type/eval/notifications and inspector expression invocation, default ports and useful output. Add any missing low-level CLI equivalents (`palette`, `key`, `click`, `rclick`, `type`, `notifications`) or shared exported functions with bounded waits; document that generic raw input can only verify dispatch, while `open`, `run`, `answer` and `script-stop` verify their effects. Do not claim `wv` was supported. The wrappers propagate errors/nonzero status. Before → after: `node tools/repro/exthost.mjs '<expr>'` → `node tools/dev-instance/index.mjs exthost-eval '<expr>'`; `node tools/repro/vs.mjs open <file>` → `node tools/dev-instance/index.mjs open <file>`. Leave completed task documents and historical repro expressions unchanged. `state.js` and the grid/view repros are not deleted or silently rewritten; US-017 owns their internal-cache migration.

- [x] **Documentation:** add the exact command synopsis above to `index.mjs` usage, plus default ports, `DEV_INSTANCE`/`DEV_CDP_PORT`/`DEV_INSPECT_PORT`, exit codes, selector ambiguity, timeout and virtualized panel behavior. In `doc/agents-common.md` under “Verifying changes”, append the following to the existing command block, preserving existing commands:

  ```bash
  node tools/dev-instance/index.mjs open <file>
  node tools/dev-instance/index.mjs run <file> [--separate]
  node tools/dev-instance/index.mjs panel [--separate <file>] [--tail <N>] [--json]
  node tools/dev-instance/index.mjs answer --button <label> [--text <text>] [--check <label>=<on|off>] [--radio <label>] [--record <cell-text>] [--separate <file>]
  node tools/dev-instance/index.mjs script-stop [--separate <file>]
  node tools/dev-instance/index.mjs exthost-eval '<js>' [--json]
  ```

  Add immediately after the block: “Commands that act wait for their observable effect; `--timeout <seconds>` bounds the wait (default 20). Exit codes are 0 success, 1 failure or timeout, 2 usage. `panel` scrolls the virtualized list to read rendered rows; `--tail N` reads the last N rows. Select a separate panel with its script file path. Use `answer` for the current dialog and quote labels and text for your shell.” Explain that inspector evaluation executes code in the extension host and `e2e.js` accepts only script and optional timeout; use environment variables for fixture input. In the review's “How the repros work” introduction add only this short note: “`e2e.js` exits 1 on timeout and 2 on usage errors; `vs.mjs` and `exthost.mjs` are compatibility wrappers around `tools/dev-instance/`.”

## Concerns

- No runtime checks can be performed by the planning agent. Claude must validate VS Code target discovery, the actual virtualized row geometry, icon markup and workbench running action against the live instance. A target can be destroyed while polling; retry safely without replaying a potentially executed click.
- The bottom-panel workbench action and new-row baseline provide the specified observable transitions. Avoid accidentally answering a subsequent dialog or stopping a different run.
- Select-record and list virtualization require scrolling, unique matches and observable selection. Panels can retain completed dialogs and identical log lines. Multiple open same-file separate panels are ambiguous and must fail instead of picking one. No new product instrumentation or React code.
- No unresolved product decision: choose the host API approach above, retain compatibility wrappers, and report errors where the UI cannot establish a postcondition. US-017 owns internal-module repro migration and verifies the bundle.

## Implementation notes

- Webview commands now evaluate in the `iframe#active-frame` execution context. If the default context is unavailable, the isolated-world fallback identifies panels from DOM structure alone.
- Separate-panel matching uses its active-frame header path and Stop icon, independent of `appInput.viewType`; workbench Stop counts ignore hidden actions via `getClientRects()`.
- Runtime review confirmed the icon shapes. The command helpers name the `CheckedIcon`, `RadioCheckedIcon`, `StopIcon` and `ARightIcon` assumptions next to their selectors.

## Acceptance Criteria

Claude runs these checks and records actual results here; no unit tests or framework. Build the extension and webview, build/install the local JS library as needed, and ensure the Python library and PowerShell prerequisites are available. Set `$env:DEV_INSTANCE='epic4'; $env:DEV_CDP_PORT='9403'; $env:DEV_INSPECT_PORT='9404'` in each PowerShell session; `start` the isolated instance and always `stop` it in `finally` with the same environment.

- [x] `node tools/repro/e2e.js tools/repro/long-running.js 1000` prints `TIMEOUT`, exits 1, and leaves no running fixture child. Missing script, invalid timeout and `node tools/repro/e2e.js tools/repro/hello.js 5000 extra` exit 2 with usage. A normal fixture completes with `script.stop` and exit 0. Run the compat README's three fixtures and inspect their completion markers.
- [x] Run `demo/index.ts` and `python_demo/demo.py` end to end using `run`, `answer` and `panel`, with at least one in `--separate` mode. Each entry point shows three button dialogs labeled `Next`, then a confirm with `No` / `Yes`, a confirm with `Yes` / `No` / `Maybe`, and a contenteditable text dialog with `Proceed`. Answer `Next` three times, `Yes`, `Maybe`, then `--text 'café Привіт' --button Proceed`; read the panel and verify the answers, Unicode text and successful completion. Neither entry point contains checkbox or radio dialogs.
- [x] Run `powershell_demo/demo.ps1` end to end with `run` and `panel`, checking its services, processes and network output and successful exit. This entry point has no dialogs, including no checkbox or radio dialogs. Use `--separate` for this demo or one of the other two, passing its file path to `panel` and `answer` as applicable.
- [x] Run `tools/repro/long-running.js` in both bottom and separate modes, stop each using `script-stop`, and verify the control transition and that the fixture process terminates.
- [x] `exthost-eval` returns a value for an expression and exits 1 for a thrown exception. Exercise one call each through the `vs.mjs` and `exthost.mjs` wrappers. Check `--help` and the documented success, failure and usage exit codes.

## Verification (Claude, 2026-12-05)

Run on Windows 11, Node 24.18.0, Python 3.12, Windows PowerShell 5.1, test instance `DEV_INSTANCE=epic4` (CDP 9403,
inspector 9404).

- `e2e.js`: `long-running.js 1500` prints `TIMEOUT`, exit 1, the fixture child (pid checked with `tasklist`) is gone;
  no script, `hello.js 5000 extra` and `hello.js abc` exit 2 with usage; `hello.js` exits 0. The three compat fixtures
  (npm/PyPI 1.0.7, PowerShell 1.0.1) end with `exit code 0`.
- JS demo (`demo/index.ts`, bottom panel): `run`, `answer --button Next` ×3, `Yes`, `Maybe`, then
  `answer --text 'café Привіт' --button Proceed`; the panel shows "You typed: café Привіт text" and `exit code 0`.
- Python demo (`python_demo/demo.py`, `--separate`): the same six answers in the separate panel, exit code 0 (instance
  started with `PYTHONPATH` set to the local library).
- PowerShell demo (`powershell_demo/demo.ps1`): runs to `exit code 0`; a full `panel` read across the virtualized
  list returns all 247 rendered lines.
- Checkboxes (`demo/components/ui.dialog.checkboxes.ts`): `--check 'Item 1=on' --check 'Item 3=on'` → "You selected:
  Item 1, Item 3"; unchecking a default-checked item works. Radio (`ui.dialog.radioboxes.ts`): `--radio two` → "You
  selected: two".
- `script-stop` on `long-running.js`, bottom and separate: the process ends; `run` → `script-stop` → `run` →
  `script-stop` chains; `script-stop` with nothing running exits 1.
- `exthost-eval '1+2'` → 3; a thrown error exits 1; `--json` with a promise returns `{"a":1}`. Wrappers
  `exthost.mjs '40+2'` and `vs.mjs notifications` work; `--help` exits 0, an unknown option exits 2.

Fixes made by Claude during verification:

- Webview content is in the nested `#active-frame` iframe, separate panels are webview targets, and the workbench has
  a hidden duplicate of each view-title action (sent back to Codex, which also restructured `script-ui.mjs` into
  readable modules: `webview-panel.mjs`, `extension-host.mjs`).
- The text field selector: `text-area-field` is on the contenteditable element itself
  (`.text-area-field[contenteditable]`, not a descendant selector).
- `answer` waits for the dialog to appear (until `--timeout`) instead of failing when the script has not shown it yet.
- Bottom-panel `script-stop` waited on a truthy Stop count, so it returned at once; it now waits for `bottomPanelIdle`
  (Run Script visible and Stop Script hidden).
- `doc/agents-common.md`: how to drive a demo, `PYTHONPATH` for the Python demos, the local JS library link.

Select-record (`--record`) was not exercised (no demo entry point uses it); its code path is unverified.

## Files Changed

Expected implementation: `tools/repro/e2e.js`, compatibility wrappers `tools/repro/vs.mjs` and `tools/repro/exthost.mjs`; `tools/dev-instance/index.mjs`, `cdp.mjs`, potentially `config.mjs`, `eval.mjs` and new focused command/helper modules; `doc/agents-common.md`, `tools/repro/compat/README.md`, the “How the repros work” introduction in `doc/reviews/extension-and-libs.md`, and this checklist/results.

No changes: completed US-002–US-015 task documents, `src/`, `shared/`, `shared_internal/`, `webview-ui/`, libraries and demos, package manifests, roadmap and epic, internal-cache repro expressions pending US-017, and release/CI configuration. This task document is planning only; implementation and verification follow review.
