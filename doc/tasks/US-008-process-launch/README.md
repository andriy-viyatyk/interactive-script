# US-008: Process-launch module (refactoring B)

## Goal

Implement [EPIC-002](../../epics/EPIC-002.md) refactoring B for [the extension and libraries review](../../reviews/extension-and-libs.md), E9, E10, E14 and E17, and make the phase 1 fixes E1, E3 and E11 structural. Centralize runtime selection and tree termination; preserve the protocol and output lifecycle. This document is a plan, not authorization to implement.

## Background

`src/code-runner/RunningProcess.ts` chooses runtimes and cwd, quotes each value, and calls `spawn` with `shell: true`. Shell expansion breaks `tools/repro/odd names/report%OS%.js`; the first workspace folder is used even for a script elsewhere. It starts the UI before awaiting Python lookup, lacks child and stdin error listeners, and can leave the process registered if launch fails. `CodeRunner.ts` owns a map keyed by view ID; the `RunningProcess` dispose callback removes the entry. `src/utils/python-utils.ts` calls deprecated `getExecutionDetails()` without a resource and discards all but the first command element. `src/types.ts` defines the cwd and Python source options; `src/constants.ts` defines the running context.

[US-002](../US-002-line-reader/README.md) introduced `LineReader`, legacy PowerShell idle flushing, stream flush on `close`, and an exit grace timer for descendants holding pipes. [US-003](../US-003-stop-and-encoding/README.md) added Python UTF-8/unbuffered environment and Windows `taskkill /T /F` with guarded fallback. Preserve both, including idempotence. [EPIC-001](../../epics/EPIC-001.md) records their verification. The current contributed settings and docs describe global ts-node and PowerShell 7 as prerequisites; `workingDirectory` defaults to `workspace`, and argument settings are arrays.

## Implementation plan

- [x] Add `src/code-runner/processLaunch.ts`. Export an async builder taking the script URI and resource-scoped configuration and returning a discriminated result: `{ ok: true, spec: { executable, args, env, cwd, displayCommand } }` or `{ ok: false, message }`. The message must name the missing runtime, installation option or relevant setting. Keep arguments as individual strings; quote and escape for the human-readable display only. The display reflects the actual executable and arguments, including any wrapper. Move the tree-kill helper here, retaining per-run duplicate-kill protection, guarded fallback and logging. `RunningProcess` retains lifecycle and protocol handling, not selection or kill mechanics. Do not add dependencies.
- [x] Resolve `cwd` using `vscode.workspace.getWorkspaceFolder(scriptUri)?.uri.fsPath` for `workspace`, falling back to `path.dirname(scriptUri.fsPath)`; `file` always uses the latter. Use the same resource URI for `getConfiguration`. Never use the first workspace folder by position. JS is `node` + `nodeArgs` + script. Python is the interpreter command prefix + `pythonArgs` + script. PowerShell is `pwsh` + `powershellArgs` + `-File` + script, or on Windows `powershell.exe` if `pwsh` is absent. If neither exists, return an actionable error.
- [x] Resolve executable names asynchronously against the inherited PATH, honoring Windows case-insensitive environment keys and `PATHEXT` order (use Windows defaults if absent); support explicit absolute/relative paths, executable permission on POSIX, spaces and Unicode. Check candidates as files, not by constructing shell commands. Keep the resolved actual path for launch and display. An existing but unlaunchable executable still needs the spawn-error path below. Do not treat a Windows batch file as directly spawnable.
- [x] For TypeScript, in order: (1) search `node_modules` from the script directory upward through and including its containing workspace folder, without walking above it; for a script outside any workspace search its own directory; (2) find `ts-node` on PATH; (3) use PATH's `node` only if its version strips types by default; (4) return an error naming local/global ts-node and a compatible Node as options. Apply `tsNodeArgs` only to ts-node and `nodeArgs` only to native Node running the script. For a local installation inspect `node_modules/ts-node/package.json` and its `bin` string or `bin["ts-node"]`, resolving relative to the package; support an installed local `.bin` shim and the actual package it points to. For a global npm `ts-node.cmd` at `<prefix>/ts-node.cmd`, inspect `<prefix>/node_modules/ts-node/package.json`; local npm shims sit under `node_modules/.bin` beside the package directory. Use the package bin entry (commonly `dist/bin.js`) with the resolved `node`: `[entry, ...tsNodeArgs, scriptPath]`. Validate the entry exists. npm documents [Windows cmd shims](https://docs.npmjs.com/using-npm/config/#bin-links); do not execute or parse arbitrary shim contents to infer a JS path. For non-Windows PATH executables invoke the resolved ts-node directly.
- [x] Detect the *selected PATH Node*, not VS Code's embedded `process.version`: asynchronously spawn its absolute path with `--version`, no shell, a short bounded timeout, and parse a normal `vMAJOR.MINOR.PATCH` response. Accept 22.18+, 23.6+, and later major versions, not 23.0–23.5; cache the in-flight/result probe keyed by resolved Node path and relevant PATH, and invalidate when it changes. Missing, timed-out or malformed version means no native fallback; include actionable guidance. No synchronous process execution or blocking extension-host probe. `nodeArgs` or `NODE_OPTIONS` may disable stripping: document that selection does not guarantee a particular script succeeds.
- [x] If a selected Windows `.cmd`/`.bat` ts-node shim has no resolvable JS entry, use the epic's last-resort `cmd.exe` wrapper, with `shell: false`, `/d /s /v:off /c` and carefully formed Windows command-line quoting (`windowsVerbatimArguments` as needed). Keep this path narrow: validate the shim path and *every* forwarded argument, including script and configured args; refuse `%`, `!`, `"`, control characters and cmd metacharacters `& | < > ^ ( )`, and refuse unsafe trailing backslashes rather than guessing. Quote each accepted value as a single token and surround the complete command as required by `/s /c`; verify actual argv round-trips on Windows, including spaces and Unicode. If any value is unsafe, return a panel message explaining the restriction and how to install a resolvable ts-node or use compatible Node; never expand it. Resolve `cmd.exe` via `ComSpec`/system directory, not a script-controlled directory. Treat other batch runtimes (including Python command prefixes or a PATH `pwsh.cmd`) conservatively with the same validated wrapper or a clear error; never pass a batch path to bare spawn. Prefer real executables where the specified lookup order permits it.
- [x] Update `src/utils/python-utils.ts` to return an executable plus a prefix array, not a single string. In `manual` mode bypass the Python extension and use `manualPythonPath || "python"` as one executable. Otherwise activate `ms-python.python` inside a guarded try, call `environments.getActiveEnvironmentPath(scriptUri)` then `resolveEnvironment(...)`, and use the resolved environment's executable path if present. If unavailable, rejected or unsupported, call `settings.getExecutionDetails(scriptUri).execCommand`; preserve all nonempty elements in order (`[exe, ...prefix]`, e.g. `conda run ... python`), then append `pythonArgs` and script. Finally use manual path / `python`. Validate return shapes and catch activation and API failures; do not concatenate a command or split a path on spaces. Apply `{ ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", PYTHONUNBUFFERED: "1" }` for every Python launch, including wrappers.
- [x] In `RunningProcess.ts`, replace command construction and spawn with the spec. For example:

  ```ts
  // before
  cp.spawn(`"${command}"`, args.map(arg => `"${arg}"`), { cwd: workDirectory, shell: true });
  // after (spec contains unquoted argv; any cmd wrapper is explicit)
  cp.spawn(spec.executable, spec.args, { cwd: spec.cwd, env: spec.env, shell: false, windowsHide: true });
  ```

  Include any required explicit wrapper spawn options in the spec. Log `displayCommand` through the existing command log. Register `child.on("error", ...)`, stdout, stderr, exit, close and stdin error handlers immediately. A missing runtime, rejected lookup, synchronous spawn throw, or asynchronous spawn error must emit `commands.log.error` with the runtime and install/setting advice, send `commands.script.stop()`, clear the running context and dispose once so `CodeRunner` removes the map entry. Catch errors in the async run itself; `CodeRunner.runProcessWithView` currently does not await it. On failed spawn Node emits `error` and subsequently `close`; `exit` may not fire. Make cleanup idempotent and do not print a misleading normal exit code. Preserve normal `exit` grace, `close` reader flush, and kill behavior. Account for Stop/view disposal while the async builder is pending: mark the run cancelled, settle UI/map once, and do not spawn after cancellation; `isRunning` must represent pending launch as well as a child.
- [x] In `sendToProcess`, check `child.stdin.writable` and attach `child.stdin.on("error", ...)` before writes; handle asynchronous EPIPE/EOF and synchronous write errors without an uncaught host error, logging diagnostics without a feedback loop through `on.console.error`. A writable check alone cannot prevent a race. Keep normal replies and line reader unchanged.
- [x] Update `documentation/installation.md`, `README.md` prerequisites, `documentation/settings.md`, and contributed descriptions in `package.json`: exact runner order, native Node's stripping and tsconfig limitations, Windows PowerShell fallback, Python API/manual fallback and command-prefix behavior, argument applicability, and containing-workspace/file cwd rule. Preserve defaults and settings names. Explain that ts-node requires Node, and restarting VS Code may be necessary after PATH changes.
- [x] Update `tools/repro/harness.js` with `workspace.getWorkspaceFolder` and any other newly used VS Code stub APIs. Normal CommonJS imports load the newly compiled module automatically; no explicit `require` for it is needed. Update `tools/repro/e2e.js` to avoid prepending the obsolete `pwsh.cmd` shim when exercising the real fallback (or make no-shim the default and retain an explicit opt-in for legacy repros); adjust its comments. Adjust `tools/repro/stop-kill.js`'s misleading `shell pid` label if touching it; it now reports the direct child or explicit wrapper.

## Concerns / Open questions

- The epic's runner order is binding. Native Node supports erasable syntax only, ignores `tsconfig.json`, and may require explicit import extensions; see [Node's TypeScript documentation](https://nodejs.org/download/release/v24.22.3/docs/api/typescript.html). `demo/index.ts` imports `interactive-script-js`, which must be installed/resolvable in the demo environment; a failure from missing library or unsupported syntax is not evidence that runner selection failed. Verify with a small erasable `.ts` demo as well if the full demo cannot run natively; report the actual limitation, do not silently use a ts-node stand-in.
- The epic's fallback necessarily invokes a command interpreter explicitly, although `spawn` itself always uses `shell: false`. Windows batch files can reinterpret arguments in the shim itself; the narrow allowlist and `/v:off` are required. Refuse unsafe inputs even if they originate in settings. Ordinary direct launches must accept `%OS%`, spaces and Unicode unchanged. Do not claim arbitrary batch shims preserve all possible arguments.
- A PATH `pwsh.cmd` is not `pwsh.exe`: the existing `tools/repro/shim/pwsh.cmd` forwards to 5.1. Test the fallback with the shim removed from PATH. Some Python environment commands may themselves be batch wrappers; apply the same safe restriction and report an actionable error when needed.
- `getActiveEnvironmentPath` and resolution can be absent on older Python extensions; fallback must handle both absence and exceptions. Preserve the full deprecated `execCommand`; interpreting a wrapper's exit as a Python error does not mean the interpreter was missing. A resource-specific interpreter and multi-root cwd need real VS Code checks in addition to the stub.
- Spawn success does not establish that a selected runtime supports the script. Missing cwd and permission errors also surface as spawn errors; include the OS error and cwd where useful. For event semantics see [Node child process events](https://nodejs.org/api/child_process.html#event-error). Check `script.start`/`script.stop` balance and map cleanup even when failure happens before a child exists.

- **Review notes (Claude).** One helper owns the batch-file case for every runtime (a ts-node shim without a resolvable entry, a pyenv-win `python.bat`, a PATH `pwsh.cmd`); call sites never special-case it. Keep `processLaunch.ts` compact and readable: small named functions (`resolveOnPath`, `resolveTypeScriptRunner`, `resolvePowerShell`, `probeNodeVersion`, `buildBatchWrapper`, `killProcessTree`), timing values as one commented constants block. Linking the dashboard entry is done by the epic lead.

## Acceptance criteria

After implementation, run from the repository root in Windows PowerShell:

```powershell
npm run compile
node tools/repro/e2e.js 'tools/repro/odd names/report%OS%.js'
$env:NO_SHIM = '1'
node tools/repro/e2e.js powershell_demo/components/text.ps1
Remove-Item Env:NO_SHIM
node tools/repro/stop-kill.js tools/repro/long-running.js
node tools/repro/stop-kill.js tools/repro/long-running.py
node tools/repro/stop-kill.js tools/repro/py-dialog-pid.py
node tools/repro/e2e.js tools/repro/js-console-loop.js
node tools/repro/e2e.js tools/repro/py-unicode-out.py
node tools/repro/timing.js tools/repro/py-buffered.py
node tools/repro/chunking.js
node tools/repro/count-output.js tools/repro/big-output-exit.js
```

The odd-name script runs literally, with no expansion or shell warning. With `pwsh` absent and the shim excluded, the PowerShell command shows `powershell.exe` and succeeds. All three stop runs show a real PID, `script.stop`, and `gone` after eight seconds. The console-loop repro ends without uncaught `write EOF`/EPIPE; its existing feedback loop is E12 and is outside this task. Python Unicode is intact and buffered steps appear around 0, 1.5 and 3 seconds. The line-reader repros retain their US-002 results. Prepare the JS repro library as documented in `tools/repro/` if `.jslib` is missing. Repro scripts report messages rather than necessarily setting a failing exit code: inspect output for `TIMEOUT` and errors.

Verify runner choices with controlled PATH and temporary project fixtures: local ts-node wins over PATH; a global npm `.cmd` resolves its JS bin with `node`; no ts-node plus the installed Node 24.18 selects native Node; older/missing Node yields guidance; `nodeArgs` and `tsNodeArgs` land in the proper argv. Check PATH/PATHEXT, spaces, non-ASCII, direct `%OS%` names, and the batch fallback's safe argv and refusal of `%`, `!`, `"` and metacharacters in both paths and settings. Exercise an unavailable executable, invalid cwd and denied executable: each produces a panel error, exactly one stop, no unhandled error, and a second run in the same view succeeds. Stop and close the view during delayed Python lookup and ensure no child starts afterward. Check Python environments API, deprecated multi-element `execCommand`, manual bypass, and fallback with two workspace folders. Verify `workingDirectory=workspace` uses the script's second folder, an outside script uses its own directory, and `file` uses the script directory.

Start `node tools/dev-instance/index.mjs start` with ts-node and the shim absent from its PATH; confirm `node --version` is at least 22.18 or 23.6 as applicable, and `pwsh` is absent. In the isolated instance open the Script UI, run a JS interactive demo (`tools/repro/raw-confirm.js`, answering its dialog), `python_demo/demo.py`, `powershell_demo/demo.ps1`, and `demo/index.ts` via native Node. Install/resolve the demo's JS library in its environment if needed; answer dialogs and inspect the displayed executable and output. If `demo/index.ts` encounters a native Node limitation, document it and also run a simple erasable TypeScript demo through native Node. Run `tools/repro/odd names/report%OS%.js` in the UI and verify literal output. Run and stop a long-running script, and close a separate panel with one running. Check `node tools/dev-instance/index.mjs logs` for launch/stdin errors; always finish with `node tools/dev-instance/index.mjs stop`.

## Implementation notes

- Deviations: centralized selection and tree-kill in `processLaunch.ts`; `.cmd` / `.bat` launches share one validated wrapper. `e2e.js` uses the legacy PowerShell shim only with `LEGACY_SHIM=1`.
- `npm run compile`: passed.
- Codex's sandbox blocks child processes (`EPERM`), so every runtime check below was run by Claude.

### Review fixes (Claude)

- A batch file wrapped inside `resolveTypeScriptRunner` / `resolvePowerShell` lost `windowsVerbatimArguments`, so
  Node would have re-quoted the `cmd.exe` argument. Both resolvers now return the raw batch path and the single
  `resolveBatch` call in `buildProcessSpec` wraps it.
- The command display doubled backslashes inside quotes; `humanQuote` now escapes only `"`.
- A stdin write error showed a red panel line when a reply reached a script that had just exited (the `write EOF` from
  `js-console-loop.js` arrives before Node records the exit). Stdin errors are now logged once to the extension-host
  console only, as the review proposed.
- Reading the settings per script resource raised VS Code's "window scoped configuration for a resource" warning;
  the seven `interactiveScript.*` settings now declare `"scope": "resource"` (per-folder values in multi-root
  workspaces; no wider exposure than the window scope, which already accepted workspace settings).

## Verification

- `npm run compile` passes.
- Repros (harness, `tools/repro/`): `report%OS%.js` runs literally (`node.EXE` with the path unexpanded); the PowerShell
  component demo selects `powershell.exe` with no shim on PATH; with `LEGACY_SHIM=1` the PATH `pwsh.CMD` goes through
  `cmd.exe /d /s /v:off /c` and runs; `stop-kill.js` on `long-running.js`, `long-running.py`, `py-dialog-pid.py`:
  child PID = script PID, `script.stop`, process gone after 8 s; `js-console-loop.js`: no uncaught `write EOF`;
  `py-unicode-out.py` intact; `timing.js py-buffered.py` steps at 0 / 1.5 / 3.0 s; `chunking.js` seven scenarios;
  `count-output.js big-output-exit.js` 100000/100000; `BUSY=20 e2e.js ps-burst.ps1` complete.
- Runner selection (scratch fixtures): a `.ts` with no ts-node runs on native Node 24.18; a fake project-local ts-node
  (`node_modules/ts-node/package.json` `bin`) wins and receives the script path; a path with spaces and `ü` works;
  with no `node` on PATH, `.ts` and `.js` show the install message and send `script.stop`.
- Test instance (`epic2`): `raw-confirm.js` dialog answered; `python_demo/demo.py` grids and confirm dialogs, then
  Stop ends it (no `python.exe` left); `powershell_demo/demo.ps1` exit 0 via `powershell.exe`; a native-Node `.ts`
  script with Unicode output and a confirm dialog; `report%OS%.js` and `a&b (copy).js` run literally; `cwd` is the
  workspace folder for a workspace script and the script's folder outside it; no launch/stdin/DEP0190 errors and no
  configuration-scope warnings in `exthost.log`.
- Not verified: PowerShell 7 (not installed), a real global npm `ts-node.cmd`, the Python extension's environments
  API (not installed in the test instance; the manual/`python` fallback was exercised), a real multi-root workspace.
- Found: `demo/index.ts` cannot run on native Node: under ESM, `import ui from "interactive-script-js"` yields the
  CommonJS exports object because the library sets only `exports.default`. ts-node (CommonJS output with interop) is
  unaffected. Recorded for phase 3 in the roadmap. Node also prints a `MODULE_TYPELESS_PACKAGE_JSON` warning on
  stderr for a `.ts` file with `import` syntax in a package without `"type"`; documented in installation.md.

## Files changed

Planned implementation: `src/code-runner/processLaunch.ts` (new), `src/code-runner/RunningProcess.ts`, `src/utils/python-utils.ts`, `tools/repro/harness.js`, `tools/repro/e2e.js`, potentially the label in `tools/repro/stop-kill.js`, `package.json` descriptions, `documentation/installation.md`, `documentation/settings.md`, and `README.md`. Update this task's checklist during implementation.

No changes needed: `src/code-runner/CodeRunner.ts` if all async failures and disposal are owned by `RunningProcess`; `src/code-runner/LineReader.ts`, `src/types.ts`, `src/constants.ts`, `shared/`, `shared_internal/`, `webview-ui/`, JS/Python/PowerShell libraries, demo sources, `tools/repro/shim/`, dependencies and lockfiles, protocol/API docs, epic and dashboard. No protocol fields change. The dashboard already lists US-008; linking it is outside this document-only request.
