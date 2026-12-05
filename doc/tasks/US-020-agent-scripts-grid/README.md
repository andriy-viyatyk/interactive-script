# US-020 — `scripts` and `grid` nodes, guide

**Status:** done 2026-12-05 · **Epic:** [EPIC-005](../../epics/EPIC-005.md) · **Prerequisite:** reviewed [US-019](../US-019-agent-call-panel/README.md), implemented first. This is a plan for review, not authorization to implement.

## Goal

Complete the `interactiveScript.call` tree with workspace script execution, grid opening and a bundled agent guide. Preserve the Run button's behavior and the existing script protocol. The epic's decisions are binding; roadmap phase 9 supplies the end-to-end check.

## Background

US-019 owns `src/agent/callAdapter.ts`, `agentTree.ts`, `guidesNode.ts`, `workspacePath.ts`, `panelNode.ts` and `src/web-view/outputViewReady.ts`; use their implemented interfaces, not a second adapter or path policy. Its adapter controls trust, the setting, JSON safety, the 100,000 UTF-8 byte serialized argument limit and result envelope. Its workspace helper realpaths candidate and workspace roots, resolving relative paths against the first folder, rejecting escapes, missing/inaccessible files separately. Reads and discovery have no side effects.

`CodeRunner.runFile` saves a TextDocument first, reports errors via notifications, then checks bottom-panel occupancy and waits for readiness. `RunningProcess.run` builds the existing language-specific spec in `processLaunch.ts`, emits `script.start`, spawns without a shell, and handles asynchronous spawn errors. `CodeRunner.runningProcess` is keyed by **view ID**, and its dispose callback deletes that ID. `runSeparate` starts the process after the separate `OutputView` is ready. The webview sends `script.start` only when the user presses its header Run button while the script is not running; `BaseView.handleMessage` forwards this restart to `runProcessWithView`. Record that restart as user-started and guard deletion by record identity so an old process cannot remove a newer record.

`interactiveScript.showGrid` explicitly uses `vscode.openWith` and `interactiveScript.gridEditor`. The manifest's default selector only covers `*.grid.json`, `*.grid.csv`, `*.fg.json`, and untitled `*.grid.json`; explicit open also handles ordinary `.json` and `.csv`. `handleWindowGridCommand` reserves a unique untitled URI, initializes JSON and opens that editor; it currently returns no name. The grid is an unsaved document, not a disk write. The existing `window.grid` path ignores `columns`; that gap is outside phase 9 and the lead records it in the epic's “Found, not in scope”. See `documentation/grid.md`, `documentation/api.md` and `documentation/settings.md` for guide links. This task extends no script protocol.

Relevant prior review: [extension and libraries, issues 5 and 8 and refactoring E](../../reviews/extension-and-libs.md): unique untitled grid names and saved-file execution; regression checks include `tools/repro/window-grid-twice.js` and existing runner repros. These were fixed earlier; preserve those fixes.

## Implementation Plan

- [x] **Runner lifecycle — `src/code-runner/RunningProcess.ts`, `CodeRunner.ts`, `src/web-view/BaseView.ts`.** Keep `runFile(filePath, document, inSeparateOutput?)`'s untitled rejection, save ordering, notifications, separate behavior and user launch formatting. Make only the shared launch changes needed for an agent-facing method, without saving or notifying for agent failures; do not restructure unrelated `RunningProcess` logic. Return a discriminated launch outcome, with descriptive coded failures propagated through US-019's adapter. Await the child's `spawn` event, not merely `cp.spawn` returning: spec failures, synchronous throw, asynchronous `error`, cancellation, view disposal and readiness timeout all settle exactly once, clean up and return an error; never hang. A script that exits immediately after `spawn` still started. Preserve existing panel error/lifecycle posts and user notifications. Keep `buildProcessSpec` and kill behavior unchanged.

  ```ts
  // Before: CodeRunner.runProcessWithView
  this.runningProcess.set(id, process);
  process.run(filePath);
  // After: reserve the view before awaiting; return actual launch outcome
  this.runningProcess.set(id, record);
  return await process.run(filePath, agentNotice);
  ```
  ```ts
  // Before: RunningProcess.run registers child listeners and returns immediately
  child.on("error", onError);
  // After: listeners include spawn and error; settle launch exactly once
  child.once("spawn", () => settleLaunch({ started: true }));
  child.once("error", error => settleLaunchFailure(error));
  ```

  Send `commands.log.info("Started by an agent: <workspace-relative path>")` to the selected view before spawn/output, once per agent launch; use the containing workspace folder's relative path with `/` separators. Emit it only after validation and reservation; it may precede an eventual launch error. Do not clear existing entries. A view-ID record holds process, canonical file, display relative file, panel, `startedBy` and ISO-8601 `since` (time of successful spawn); expose only launched live processes in a copied snapshot. Include user launches, including starts from a separate panel; no getters create views or resolve paths. Reserve bottom while readiness/launch is pending so concurrent agent/user starts cannot both launch; recheck after readiness, and release on every failure. A busy agent call returns `code: "busy"` with no busy notification. Preserve user busy notification and save-before-busy semantics.

  Keep the existing separate creation and start after readiness. A later user header Run sends `script.start` through `BaseView.handleMessage` to `runProcessWithView`; record that launch with `startedBy: "user"`. Guard callback deletion by record identity. Bound readiness and settle on disposal. Do not change webview messages. `stop()` targets bottom; `stop(file)` resolves an existing workspace path and stops all currently live or pending separate views whose canonical file matches, never the bottom. Return `{ stopped: number }` (zero is not an error); repeated stop is safe. Allow multiple separate views for the same file and identify all of them in `list`. Cancellation and exit remove records once, including view disposal; stop uses existing process-tree kill.

- [x] **`src/agent/scriptsNode.ts` and `src/agent/agentTree.ts`.** Add static ai-vision `scripts` node, methods and property metadata, side-effect-free `provide` and `list` getter. `run(file, options?)` requires a nonempty string and an optional plain object containing only boolean `separate`; reject malformed input with `invalid-input`. Resolve using `workspacePath.ts`; require a regular existing file and case-insensitive `.js`, `.ts`, `.py` or `.ps1` suffix. Canonicalize for identity and compare open file documents' realpaths to detect dirty aliases without opening or saving a document. If an open matching document is dirty, run the saved file and include `unsavedChanges: true`; omit otherwise. Return `{ started: true, file: <workspace-relative path>, panel: "bottom" | "separate", unsavedChanges?: true }` after successful spawn. Failures return the adapter's `{path,error,code}` rather than a false success; outside paths retain `outside-workspace`. `list` returns an array of `{file, panel, startedBy: "agent" | "user", since}`; for user files outside the workspace retain their absolute file path. `stop(file?)` validates and resolves the optional file consistently with run; reject escapes. Document all semantics in `$help`.

  ```ts
  // Before: US-019 root exposes panel and guides
  { panel, guides }
  // After: same static root, with descriptors for both new nodes
  { panel, scripts, grid, guides }
  ```

- [x] **`src/agent/gridNode.ts`, `src/utils/common-commands.ts`.** `open(file)` validates nonempty string, uses the workspace helper and a regular file, accepts case-insensitive `.json`/`.csv` (including `.grid.*` and `.fg.json`), then awaits `vscode.openWith(uri, "interactiveScript.gridEditor", { preserveFocus: false })`; return `{opened: <workspace-relative path>}`. Do not change the editor selector. `show(data, options?)` accepts an array of plain objects and an optional plain object containing only `title?: string`; reject invalid inputs before side effects. The adapter's 100,000-byte limit covers the entire serialized args, not a separate data-only limit. Call the existing `handleWindowGridCommand(commands.window.showGrid({data, ...options}))`; return `{opened: <actual untitled filename>}`. Propagate errors through the adapter.

  ```ts
  // Before: common-commands.ts, after openWith
  return;
  // After: return the reserved URI that was actually opened
  return untitledUri;
  ```
  Returning the opened URI is the only change to `common-commands.ts`; existing callers may ignore it. Retain unique reservation and cleanup on all paths.

- [x] **`src/agent/guidesNode.ts`.** Keep bundled static text and side-effect-free `children()`; list `overview` and `entries` and expose both through `index`. Update root overview/help to name `panel`, `scripts`, `grid`, `guides` and `$help`. The overview must explain `interactiveScript.call(path, args)` and object form, `args: []` for zero-argument methods, result `{path,result?,error?,code?,hint?,truncated?,totalLength?,shown?,total?,resolvedUpTo?}` and checking `error`, panel show/push/read/state/clear and `dialogResult`, user-click-only dialog answers, scripts and grid examples and disk/dirty rules, workspace restrictions, Restricted Mode's current command-not-found behavior and adapter defense, `interactiveScript.agentAccess` default on and `disabled`, and the args/response limits. Explain boards tree `commands.execute("interactiveScript.call", "panel.push", [["hello"]])` and a board with `appScripting`: `await persephone.call("commands.execute", { args: ["interactiveScript.call", "panel.push", [["hello"]]] })`. Point to `documentation/api.md`, `documentation/grid.md`, `documentation/settings.md`; `documentation/agent-access.md` is deferred to epic close.

  `entries` explains strings, `{command,data?,commandId?}`, IDs/update in place, atomic validation, output channel routing, immediate `{entryIds,dialogIds}` and subsequent `dialogResult`, and refusal of file/window/console/lifecycle commands. Include one valid JSON example for **each** command below, derived from `documentation/api.md` and shared command shapes (the names are wire commands, not JS method names):

  ```json
  {"command":"log.text","data":"Heading"}
  {"command":"log.log","data":"Message"}
  {"command":"log.info","data":"Info"}
  {"command":"log.success","data":"Done"}
  {"command":"log.warn","data":"Warning"}
  {"command":"log.error","data":"Error"}
  {"command":"output","data":"Output channel text"}
  {"command":"output.clear"}
  {"command":"output.grid","data":{"data":[{"name":"Ada"}]}}
  {"command":"output.text","data":{"text":"Details"}}
  {"command":"output.progress","commandId":"progress-1","data":{"label":"Working","value":1,"max":2}}
  {"command":"input.confirm","data":{"message":"Continue?","buttons":["Yes","No"]}}
  {"command":"input.text","data":{"title":"Name"}}
  {"command":"input.buttons","data":{"buttons":["Yes","No"]}}
  {"command":"input.checkboxes","data":{"items":[{"label":"One","checked":true}]}}
  {"command":"input.radioboxes","data":{"items":["One","Two"]}}
  {"command":"input.selectRecord","data":{"records":[{"name":"Ada"}]}}
  {"command":"input.date","data":{"title":"Date"}}
  {"command":"input.grid","data":{"columns":[{"key":"name"}],"result":[{"name":"Ada"}]}}
  {"command":"inline.select","data":{"label":"Choose","options":["One","Two"]}}
  {"command":"inline.confirm","data":{"message":"Continue?"}}
  {"command":"inline.text","data":{"title":"Name"}}
  {"command":"inline.date","data":{"title":"Date"}}
  ```

## Concerns

- Launch outcome must resolve even when stop/dispose races spec construction or spawn; promise ownership and view generations matter. Preserve user behavior including restart via the separate panel. Realpath is a point-in-time check, not a filesystem lock; use the resolved path for launch/open and never claim otherwise.
- `window.grid` currently discards columns; the lead records this existing gap in the epic's “Found, not in scope”. `grid.show` does not accept columns. Existing script callers should continue to work. The exact list/stop behavior for duplicate separate panels is settled above.
- Boards' `commands.execute` first checks `getCommands(false)`, then spreads arguments and wraps the command result. A contributed command must be discoverable before activation. Boards' development hook invokes the real `persephone_call` language model tool; it may require an approval click. Its `activate` exports no API, and its MCP server is disabled by default. Do not confuse this repo's `persephone-vscode` connection with the isolated window.
- No unresolved design questions. The task narrows `grid.show` options to `title` while the existing column gap remains outside phase 9.

## Acceptance Criteria

Lead runs after US-019 lands. No unit tests. Build with `npm run compile`; use PowerShell `$env:DEV_INSTANCE='epic5'; $env:DEV_CDP_PORT='9413'; $env:DEV_INSPECT_PORT='9414'` and `node tools/dev-instance/index.mjs start --fresh`. The workspace is this repo. For the direct checks activate Interactive Script from the workbench first, since `exthost-eval` binds `vscode` only after activation; the separate fresh-window boards check below deliberately avoids this. Inspect the JSON envelope and `error`, not only the CLI exit status. Substitute the actual workspace-relative path returned by the implementation. Restore temporary configuration and dirty documents and stop the instance in `finally`.

- [x] Walk root, `scripts.$help`, `grid.$help`, `guides.$help`, `guides["overview"]`, `guides["entries"]`; reading `scripts.list` and guides in a fresh window does not open a view. Check all guide examples against the actual API, names, and validation. Check unknown/invalid inputs, 100,000-byte args rejection, disabled setting and Restricted Mode using US-019's procedures.
- [x] Run `node tools/dev-instance/index.mjs exthost-eval "vscode.commands.executeCommand('interactiveScript.call','scripts.run',['demo/components/ui.dialog.confirm.ts'])" --json`. Prepare the JS demo library per `doc/agents-common.md`. Assert `{started:true,file,panel:'bottom'}`, inspect `node tools/dev-instance/index.mjs panel --json` for the agent line **before** script output and the confirm; use `node tools/dev-instance/index.mjs answer --button Yes` (choose the actual default label if different), then verify the script prints the answer. While it waits at its next dialog, call `scripts.list` with no args and check file, panel, `startedBy:'agent'`, ISO timestamp; call `scripts.stop` with `[]`, observe process gone and `list` empty. Separately run via Run button and verify `startedBy:'user'`, saving, existing notifications, and stop behavior.
- [x] Run the demo with `{separate:true}`; inspect `panel --separate demo/components/ui.dialog.confirm.ts --json`, verify the agent notice, list it, and call `scripts.stop` with `["demo/components/ui.dialog.confirm.ts"]`. Check it disappears. Verify a user restart from the separate header is recorded as user-started, and that `stop(file)` stops two separate views of the same file. A busy bottom panel returns `busy` without a notification, and user Run still gives its existing notification. Best effort: exercise view close during launch and concurrent run/stop.
- [x] Refuse an absolute external existing script and `../` escape with `outside-workspace`; if practical create a disposable junction/symlink within the workspace to an external existing file and verify the same, then remove only the fixture. Reject a workspace non-script extension and invalid options. Open a demo document, make a reversible unsaved edit with a distinctive output marker, call `scripts.run`, assert `unsavedChanges:true`, original disk output runs and the document remains dirty/unchanged; discard only the test edit. Verify missing runtime/spec and invalid file settle with coded errors and no orphan. Check user Run continues to save the same document before launch.
- [x] Use disposable workspace `.csv` and `.json` fixtures; invoke `grid.open` for each through `interactiveScript.call`, verify the actual custom editor tab, rows and `{opened}`. Also try the three selector suffixes and reject external and other extensions. Invoke `grid.show` with `[[{name:'Ada',count:2}],{title:'Report'}]`, check returned untitled name, rendered rows and dirty untitled document; it must not exist on disk. Call twice with same title, check distinct names and JSON, and run `tools/repro/window-grid-twice.js` via its documented extension-host repro. Restore fixtures.
- [x] Roadmap end to end in one session, all via `interactiveScript.call`: `panel.push` log lines, push `input.confirm`, capture `dialogIds[0]`, answer using `answer --button Yes`, retrieve via `panel.dialogResult`, `grid.open` or `grid.show`, run a demo, inspect output and stop it. Do not answer through an API.
- [x] Stop, then `node tools/dev-instance/index.mjs start --fresh --extension C:\projects\vscode-persephone-boards` (use existing `dist/`, do not build or edit that repository). Its `src/chatTool/devInvokeHook.ts` registers `globalThis.__persephoneInvokeTool` in Development mode, calling `vscode.lm.invokeTool('persephone_call', ...)` through the real boards adapter/tree. Activate only boards first if needed, and confirm Interactive Script is inactive before the first call. From `exthost-eval`, use this concrete expression (the hook returns text parts; inspect the outer boards result and nested Interactive Script envelope):

  ```js
  (async () => { const m = Object.values(require.cache).find(x => x.filename.replace(/\\/g,'/').toLowerCase().endsWith('/vscode-persephone-boards/dist/extension.js')); if (!m) throw Error('Boards is not active yet'); const v = m.constructor._load('vscode', m); const e = v.extensions.getExtension('andriy-viyatyk.interactive-script'); const before = {active:e.isActive, known:(await v.commands.getCommands(false)).includes('interactiveScript.call')}; const result = await globalThis.__persephoneInvokeTool({path:'commands.execute',args:['interactiveScript.call','scripts.list']}); return {before,result,after:e.isActive}; })()
  ```

  Pass that expression as the `exthost-eval` argument with `--json --timeout 60`. Wait for boards' `onStartupFinished` activation; retry only if the expression says boards is not active. This uses boards' cached module to obtain its own VS Code API because the harness's `vscode` binding is undefined before Interactive Script activates. If tool approval is displayed, click it in the isolated window. Assert `before.active === false`, `before.known === true`, a successful result and `after === true`. This establishes implicit onCommand activation through boards' own discovery. If it fails, fix this extension's command contribution/activation, not boards. Repeat through the hook with `args:['interactiveScript.call', path, args]` for panel push/dialog/result, scripts run/list/stop, grid open/show; inspect `executed`, `resultType`, nested `result` and any `pending` (boards has a 30-second timeout). Answer dialogs in the test window. For no-args list omit the third argument, whereas methods use `[]`. Stop the instance.
- [x] Run `npm run compile` and appropriate existing runner/grid repros, including `node tools/repro/e2e.js <demo>` and `tools/repro/window-grid-twice.js`; lead runs project CI checks per `doc/agents-common.md` and `.github/workflows/ci.yml`. Report any existing lint warnings separately. No webview rebuild is needed unless implementation changes webview source.

## Files Changed

- Planned: `src/agent/scriptsNode.ts`, `src/agent/gridNode.ts`, `src/agent/agentTree.ts`, `src/agent/guidesNode.ts`; `src/code-runner/CodeRunner.ts`, `src/code-runner/RunningProcess.ts`, `src/web-view/BaseView.ts`, `src/utils/common-commands.ts`. The lead records the existing grid columns gap under “Found, not in scope” in `doc/epics/EPIC-005.md`. `package.json` only if the fresh-window discovery check shows US-019 omitted the required contribution. Update this task checklist during implementation.
- **No changes:** `src/agent/callAdapter.ts`, `workspacePath.ts`, `panelNode.ts`, `src/web-view/outputViewReady.ts`, `src/web-view/OutputView.ts`, `src/web-view/GridView.ts`, `activateView.ts`, `src/code-runner/activateCodeRunner.ts`, `processLaunch.ts`, `shared/commands/*`, `shared/types.ts`, `shared/protocol.ts`, `webview-ui/**`, `media/**`, script client libraries and demos, `documentation/**`, `tools/dev-instance/**`, `doc/active-work.md` (already linked), and `C:\projects\vscode-persephone-boards/**`. No source or protocol changes are made while planning.

## Implementation notes

No plan deviations. Build, runtime acceptance checks and repros remain for the lead to run.

## Verification (lead, 2026-12-05)

Same instance, with vscode-persephone-boards loaded from its built `dist/` (`start --extension`).

- **Build fix by the lead.** `createScriptsNode` / `createGridNode` return types widened to
  `IAiVisible & Record<string, unknown>` (excess-property errors).
- **Review fixes by the lead.** The panel mirror drops a stopped script's unanswered dialogs from `state.openDialogs`;
  the guide's Restricted Mode sentence corrected (the development host stays active and the adapter refuses).
- `$help` of root, `scripts`, `grid`, `guides`; all 23 `guides["entries"]` examples pushed in one batch were accepted
  and rendered.
- `scripts.run('demo/components/ui.dialog.confirm.ts')` → `{ started, file, panel: "bottom" }`; the panel showed
  `Started by an agent: demo/components/ui.dialog.confirm.ts` before the script header; `answer --button Yes` →
  "You pressed: Yes"; `scripts.list` → `startedBy: "agent"` with an ISO time; a second run → `code: "busy"` (no
  notification); `scripts.stop([])` → `{ stopped: 1 }`, list empty. Run button → `startedBy: "user"`.
- Two `{ separate: true }` runs listed, `scripts.stop(['demo/components/ui.dialog.confirm.ts'])` → `{ stopped: 2 }`.
- PowerShell `powershell_demo/components/dialog_confirm.ps1` run and answered through the tree. The Python demo
  launched but the instance had no `PYTHONPATH` for the local library (checked in the installed-VSIX run below).
- Refused with `outside-workspace`: an absolute path outside, `../persephone/...`, `../vscode-persephone-boards/...`,
  and a junction under `.vscode-test/` pointing outside (`scripts.run` and `grid.open`; junction removed). Refused with
  `invalid-input`: `package.json` (extension), unknown option; `file-unavailable`: a missing file.
- Unsaved edit in an open demo: result `unsavedChanges: true`, the saved file ran (marker line absent), the editor
  stayed dirty; reverted, no change on disk.
- `grid.open` on `.vscode-test/grid-fixtures/people.csv` and `.json` opened the grid editor with the rows;
  `grid.show(rows, { title: 'Report' })` twice → `Report.grid.json`, `Report-2.grid.json`, dirty, not on disk;
  `grid.show('nope')` and `grid.open('demo/index.ts')` refused.
- **Roadmap "Done when" through vscode-persephone-boards**: its development hook `__persephoneInvokeTool`
  (`commands.execute` with `interactiveScript.call`) pushed log lines, pushed a confirm (answered Yes by the user, read
  back with `dialogResult`), opened a grid, ran a demo, listed it and stopped it.
- Not exercised: view close during launch and concurrent run/stop (best effort per the plan).
