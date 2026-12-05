# Interactive Script: extension host and client libraries review

Scope: `src/`, `shared/`, `shared_internal/`, `interactive-script-js/`, `interactive-script-py/`,
`powershell_demo/interactive-script-ps.ps1`, `package.json`, `.vscodeignore`, `.github/workflows/`.
The React webview (`webview-ui/`) was reviewed separately. I only read the messages it sends and receives.

## How the repros work

All repro files are in `tools/repro/`. No project source file was changed.

`e2e.js` exits 1 on timeout and 2 on usage errors; `vs.mjs` and `exthost.mjs` are compatibility wrappers around `tools/dev-instance/`.

- `harness.js` loads the **compiled extension code** (`out/src/code-runner/RunningProcess.js`, `out/src/utils/events.js`)
  with a stub `vscode` module. The repros therefore run the real parsing, spawning and kill code against real child
  processes, outside VS Code.
- `e2e.js <script>` runs a script through the real `RunningProcess.run()` and prints every message the webview would
  receive. `REPLY=<text>` answers `input.*` / `inline.*` requests the way the webview does. `BUSY=<ms>` makes the
  "extension host" spend that long on each message.
- PowerShell: `pwsh` 7 is not installed on this machine, and downloading a portable copy was not permitted. `shim/pwsh.cmd`
  forwards to Windows PowerShell 5.1, so the extension's hard-coded `pwsh` command still works. PowerShell results are
  therefore **verified on Windows PowerShell 5.1**. The pwsh 7 behaviour is inferred from the same code and is marked
  that way.
- Python uses the repo copy of `interactive-script-py` on `PYTHONPATH`. `pystub/dateutil` is a 3-line stand-in for the
  missing dependency (bug 4).
- The JS library is compiled into `tools/repro/.jslib` with the root `tsc`.
- **Verified in VS Code** means it was reproduced in the isolated Extension Development Host (`tools/dev-instance`,
  instance `a`). The helpers are `vs.mjs` (palette, quick open), `exthost.mjs` (evaluates code in the extension host,
  for example `state.js`), and `grid-*.js`/`.mjs`.

---

## 1. Bugs

Ordered by user impact.

### 1. On Windows, Stop (and closing the panel) does not end the script
**Severity: high. Verified: harness and VS Code.**
`src/code-runner/RunningProcess.ts:87-91` (`stop`), `:72-85` (setter used by `dispose`), `:267-274` (`spawn(..., { shell: true })`).

**What happens.** With `shell: true`, `this.child` is the `cmd.exe` wrapper, not the script. `child.kill("SIGKILL")`
ends only `cmd.exe`. `node`, `python`, or the `ts-node.cmd → node` chain keeps running with no UI. The panel still shows
`exit code null` and is ready for a new run.

The same applies when a "Run Script Separate" panel or the Script UI view is closed while a script runs (`dispose` →
setter → `kill`). Scripts that loop or compute keep running in the background. A Python script that is waiting for a
dialog answer **never exits**: after Stop its stdin is closed, the reader thread in
`interactive_script_py/response_handler.py:17-20` ends, and the awaited future is never resolved.

**Repro.**
- `node tools/repro/stop-kill.js tools/repro/long-running.js`
- `node tools/repro/stop-kill.js tools/repro/long-running.py`
- `node tools/repro/stop-kill.js tools/repro/py-dialog-pid.py`

Each prints `STILL RUNNING -> node.exe/python.exe <pid>` 8 s after Stop. `py-stdin-closed.js` shows the
Python-dialog hang on its own.

In VS Code: run `tools/repro/long-running.js`, then run "Interactive Script: Stop Script". The panel printed
`exit code null`, but the script's heartbeat file kept updating (the process was killed by hand afterwards).

**Fix.**
- On Windows, kill the tree with `taskkill /pid <pid> /T /F`, or use the `tree-kill` package.
- Better: spawn without a shell (see refactor B), so `child` is the interpreter itself.
- In the Python library, resolve or cancel the pending futures and exit when stdin reaches EOF.

### 2. PowerShell: back-to-back commands are merged and everything after them is lost
**Severity: high for PowerShell users. Verified on Windows PowerShell 5.1.**
`powershell_demo/interactive-script-ps.ps1` writes every command with `Write-Host "[>-command-<] $payload" -NoNewline`
(21 call sites, for example `:127`, `:210`, `:259`). The parser is `RunningProcess.ts:136-167` (`normalizeCommandLines`).

**What happens.** The PowerShell library never writes a newline after a command. This only works while each
`Write-Host` reaches the extension as its own stdout `data` event. When two writes land in the same pipe read, the
line becomes `[>-command-<] {...}[>-command-<] {...}`, which is not valid JSON. `normalizeCommandLines` then keeps
appending every later line into `unprocessedLine`, with no newline between them. No further output, log, or dialog
reaches the panel, and the leftover buffer is dropped at exit.

Whether two writes merge depends on timing. A busy extension host is enough: other extensions, or rendering a big grid.

**Repro.** `node tools/repro/chunking.js` case 4 feeds the exact bytes captured from PowerShell; `ps-nonewline.ps1`
captures them. End to end:
- `BUSY=20 node tools/repro/e2e.js tools/repro/ps-burst.ps1` (300 `$ui.log` calls, then normal output) delivers
  `message 1`, then nothing. `[never processed]` holds the rest.
- Without `BUSY`, all 300 arrived in my runs. That is why the demo looks fine.

**Fix.**
- Library: write each command as one line, for example `[Console]::Out.WriteLine(...)`, or `Write-Host` without
  `-NoNewline`.
- Extension: split commands on `\n` only, and never merge several lines into one command (refactor A).

### 3. Non-ASCII text is garbled or crashes Python and PowerShell scripts on Windows
**Severity: high. Verified (Python 3.12; Windows PowerShell 5.1 for PowerShell).**
`RunningProcess.ts:267-274` spawns without setting an encoding environment. Python reads stdin at
`response_handler.py:18` (`for line in sys.stdin`). PowerShell reads at `interactive-script-ps.ps1:67`
(`[Console]::In.ReadLine()`); `:28` sets only `$OutputEncoding`, which does not affect console I/O.

**What happens.** When stdout and stdin are pipes, Python on Windows uses the ANSI code page (cp1252 here) and
PowerShell uses the console code page. The extension writes and reads UTF-8.
- Python `print("café 100€")` shows as `caf� 100�`. `print("Привіт")` raises `UnicodeEncodeError` and kills the script.
  `ui.*` commands survive only because `json.dumps` escapes non-ASCII.
- Text typed in a dialog arrives in Python as `ÐŸÑ€Ð¸Ð²Ñ–Ñ‚ cafÃ©`. This also corrupts **file paths returned by
  `ui.file.open/save`** when a folder name is not ASCII, for example a Cyrillic Windows user name.
- PowerShell is garbled in both directions: `$ui.log` with Cyrillic arrives as `?????? caf�`, and a dialog answer
  arrives as box-drawing characters.

**Repro.**
- `node tools/repro/e2e.js tools/repro/py-unicode-out.py`
- `REPLY="Привіт café" node tools/repro/e2e.js tools/repro/py-unicode-in.py`
- `REPLY="Привіт café" node tools/repro/e2e.js tools/repro/ps-unicode.ps1`

**Fix.**
- Extension: spawn Python with `env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" }`.
- Python library: call `sys.stdout.reconfigure(encoding="utf-8")` and the same for stdin on import.
- PowerShell library: set `[Console]::OutputEncoding` and `[Console]::InputEncoding` to UTF-8 at the top.

### 4. `interactive-script-py` does not import on a clean install
**Severity: high. Verified, including the published package.**
`interactive_script_py/commands/input_date.py:3` has `from dateutil import tz`, but `pyproject.toml:11` says
`dependencies = []`.

**What happens.** `from interactive_script_py import ui` raises `ModuleNotFoundError: No module named 'dateutil'`
unless something else, such as pandas, happens to install `python-dateutil`. PyPI's metadata for the published 1.0.7
has `requires_dist: None`.

**Repro.** Run `node tools/repro/e2e.js tools/repro/py-unicode-out.py` without the `pystub` entry on `PYTHONPATH`
(this was the first run); the traceback appears. To check PyPI:
`curl https://pypi.org/pypi/interactive-script-py/json`, then look at `info.requires_dist`.

**Fix.** Replace `tz.tzlocal()` with the standard library (`datetime.now().astimezone().tzinfo`), or add
`python-dateutil` to `dependencies`.

### 5. A second `window.showGrid` with the same title produces broken JSON
**Severity: medium. Verified in VS Code.**
`src/utils/common-commands.ts:22-25`

**What happens.** The untitled URI depends only on the title (`untitled:Report.grid.json`, or `data.grid.json` when
there is no title). If that untitled document is still open, for example after running the same script twice,
`edit.insert(uri, Position(0,0), json)` puts the new JSON **in front of** the old one. The result is
`[{"run":2}][{"run":1}]`, a "[0 rows]" grid, and a JSON problem marker.

**Repro.** `node tools/repro/exthost.mjs "$(cat tools/repro/window-grid-twice.js)"` calls the extension's own
`handleWindowGridCommand` twice. It returned `validJson: false`; see `shot-grid-twice.png`.

**Fix.** Choose a free name (`Report-2.grid.json`), or replace the whole content when the document already exists.

### 6. Stdout and stderr parsing breaks at chunk boundaries
**Severity: medium. Verified.**
`RunningProcess.ts:121-134`, `:136-167`, `:169-177`

**What happens.**
- **(a) Split plain lines.** A plain line split across two `data` events is shown as two log lines. A real run of
  `big-output-exit.js` split 109 of 100,000 lines.
- **(b) Split UTF-8 characters.** `data.toString()` runs per chunk, so a character split between chunks becomes
  `U+FFFD`, inside commands as well (`"��ривіт"`).
- **(c) One bad line swallows the rest.** Any line that starts with `[>-command-<]` but is not valid JSON makes every
  later line accumulate in `unprocessedLine`, so all remaining output disappears.
- **(d) Stderr.** `text.trim().split("\n")` runs per chunk. It strips indentation (Python traceback code lines lose
  their 4 spaces) and splits lines the same way.
- **(e) Leftover `\r`.** Lines keep a trailing `\r` from CRLF output.

**Repro.**
- `node tools/repro/chunking.js` covers cases 1, 2, 3, 5 and 7.
- `node tools/repro/count-output.js tools/repro/big-output-exit.js` prints the number of fragments.

**Fix.** See refactor A: `stdout.setEncoding("utf8")`, keep the incomplete tail in a buffer, split on `/\r?\n/`, treat
each line on its own (command if it parses, text otherwise), and do the same for stderr.

### 7. After hiding the Script UI view twice, runs go to a disposed webview
**Severity: medium. Verified in VS Code.**
`src/web-view/BaseView.ts:228-235` (`if (this.disposed) return;`) and `:262-273`

**What happens.** The single `OutputView` instance is resolved again each time the view is shown. The first hide sets
`disposed = true` and the flag is never reset. On the second hide `dispose()` returns early, so `onDispose` never
fires and `Views.output` keeps pointing at the dead webview.

Run Script then starts the process (the Stop button appears), but its output and dialogs are posted into the void.
A script waiting for a dialog hangs. Showing the view again does not replay the request.

**Repro.** In VS Code: hide the "Script UI" view (`interactiveScript.bottomPanel.removeView`), show it, hide it again,
then run `tools/repro/raw-confirm.js` and show the view. `state.js` reported
`{"output":true,"outputDisposed":true}`. The panel stayed empty with the script running; see `shot-hidden-run.png`.

**Fix.** Reset `disposed` (and `whenReady`) in `resolveWebviewView`, and subscribe to the dispose event once per
resolve.

### 8. Run Script is silent before the panel is opened, and runs the saved file instead of the editor content
**Severity: medium. Verified in VS Code.**
`src/code-runner/CodeRunner.ts:45`; `src/code-runner/activateCodeRunner.ts:5-21`

**What happens.**
- **(a) No feedback before the panel exists.** Before the Script UI view has been opened once, `Views.output` is
  undefined, so "Interactive Script: Run Script" from the Command Palette does nothing. The extension activated
  (`onCommand:interactiveScript.runScript` appears in `exthost.log`), but there was no message, no panel and no
  process.
- **(b) Unsaved edits are ignored.** Run spawns the file on disk; nothing calls `document.save()`. A buffer edited to
  `console.log("EDITED BUT NOT SAVED")` printed the old `hello from hello.js`.

**Repro.**
- (a) Fresh instance: open `tools/repro/hello.js` and run the palette command; see `shot-run-before-panel.png`.
- (b) The `exthost.mjs` snippet in this review edits `hello.js` without saving and runs it.

**Fix.**
- (a) If `Views.output` is missing, run `interactiveScript.bottomPanel.focus`, then await `whenReady`.
- (b) Save the document before running, or add a `saveBeforeRun` setting.

### 9. `.ts` needs a global `ts-node` and `.ps1` needs `pwsh` 7, with no fallback or guidance
**Severity: medium. Verified.**
`RunningProcess.ts:227` and `:236`

**What happens.** Both names are resolved only through `PATH`. A project-local `ts-node` in `node_modules/.bin` is
not used. Windows PowerShell 5.1, which every Windows machine has, is never tried. `documentation/installation.md` is
"Under Construction".

On this machine a `.ps1` run only prints `'"pwsh"' is not recognized as an internal or external command`.

**Repro.** `NO_SHIM=1 node tools/repro/e2e.js powershell_demo/components/text.ps1`

**Fix.**
- Look in `<workspace>/node_modules/.bin` first.
- On Node ≥ 22.18 or 23.6, run `.ts` with plain `node`, which strips types by default.
- Fall back to `powershell.exe` on Windows.
- When the launch fails, show a clear message.

### 10. File names are expanded by the shell
**Severity: medium-low. Verified (Windows directly; POSIX by simulating `/bin/sh -c`).**
`RunningProcess.ts:267-274` puts the command and every argument in double quotes and passes `shell: true`.

**What happens.**
- **Windows.** `cmd.exe` expands `%VAR%` even inside quotes. `odd names/report%OS%.js` runs
  `...reportWindows_NT.js` and fails with "Cannot find module".
- **macOS/Linux.** Double quotes do not stop `$(...)`, backticks or `$VAR`, so a file named `x-$(cmd).js` runs `cmd`.
- **Settings arguments.** A `nodeArgs` or `pythonArgs` value that contains `"` breaks the command line.

Node itself warns on every run: `DEP0190 Passing args to a child process with shell option true`.

**Repro.**
- `node tools/repro/e2e.js "tools/repro/odd names/report%OS%.js"`
- `sh tools/repro/posix-quoting.sh`

**Fix.** `spawn(executable, args, { shell: false })`. On Windows, resolve `.cmd` shims explicitly or use
`cross-spawn`.

### 11. Python `print()` output only appears at exit or at the next `ui.*` call
**Severity: medium. Verified.**
`RunningProcess.ts:229-231`: Python is spawned with neither `-u` nor `PYTHONUNBUFFERED`.

**What happens.** Python buffers stdout fully when it is a pipe. Progress prints from a long loop all arrive together.
In the repro, prints at 0 s, 1.5 s and 3 s all arrived at 4.6 s.

**Repro.** `node tools/repro/timing.js tools/repro/py-buffered.py`

**Fix.** Add `PYTHONUNBUFFERED=1` to the Python spawn environment (together with the encoding variables from bug 3).

### 12. Console redirection: `unsubscribe()` loses output, and logging inside the callback loops forever
**Severity: low-medium. Verified.**
`RunningProcess.ts:100-104` and `:401-406` (redirect, never cleared); `interactive-script-js/src/handlers.ts:61-66`;
`response_handler.py:65-67`.

**What happens.**
- **(a) Unsubscribe never reaches the extension.** It only removes the local callback. No message tells the extension
  to stop, so every later `console.log` line is still sent to the script's stdin and dropped. In the repro,
  "printed AFTER unsubscribe" never appears.
- **(b) Feedback loop.** A callback that calls `console.log` (for example to add a timestamp) is called again with its
  own output. One `console.log` triggered **87,075 callbacks in 2 s** (81,559 in VS Code).

**Repro.**
- `node tools/repro/e2e.js tools/repro/js-console-unsubscribe.js`
- `node tools/repro/e2e.js tools/repro/js-console-loop.js`

**Fix.**
- Add `off.console.log` and `off.console.error` commands and send them from `unsubscribe`.
- Document (b), or have the library suspend redirection while the callback runs.

### 13. The grid editor sends the document back to its own webview
**Severity: low-medium. Verified in VS Code.**
`src/web-view/GridView.ts:46-50`, `:73-80`, `:98-111`

**What happens.** `onDidChangeTextDocument` also fires when only the dirty state changes. A single
`skipDocumentChange` boolean absorbs just one event.

Measured:
- The first cell edit from a clean document comes back to the grid once.
- An outside text edit sends 2 `gridEditor.changed` messages.
- **Every save sends 2.**

Each message makes the webview re-parse the whole file and replace all rows with new ids
(`GridViewModel.updateGridDataFromContent`), resetting focus. On large files this is expensive.

**Repro.** Open the grid with `grid-open.js` and install the counter with `grid-count.mjs install`. Then run
`grid-webview-edit.mjs` (the same message a cell edit sends), `grid-edit.js` or `grid-save.js`, followed by
`grid-count.mjs`.

**Fix.** Ignore events whose `e.contentChanges.length === 0`. Suppress echoes by comparing with the last content
received from the webview (or by `document.version`) instead of a boolean.

### 14. No `error` listener on the child's stdin
**Severity: low. Verified in VS Code.**
`RunningProcess.ts:198-203`

**What happens.** A write after the script closed its stdin, or after it exited (`onExit` waits 100 ms before
`dispose`), raises an unhandled `'error'` event. `exthost.log` shows `[error] Error: write EOF` during the
`js-console-loop.js` run. In the standalone harness the same event crashes the host process.

**Fix.** `child.stdin.on("error", () => {})` (log it), and check `child.stdin.writable` before writing.

### 15. Parsing one large command takes quadratic time and blocks the extension host
**Severity: low. Verified.**
`RunningProcess.ts:123-128`, `:140`, `:164`

**What happens.** Every chunk rebuilds the whole pending line and runs `split`, `startsWith` and `trim` on it.
`handleCommand` then parses the JSON a second time.

| Command size | Time blocked |
|---|---|
| 16.6 MB (200k grid rows) | 1.1 s |
| 33.4 MB | 4.2 s |

During that time every extension in the window is frozen.

**Repro.** `BIG_N=400000 node tools/repro/big-command-timing.js`

**Fix.** Refactor A: keep chunks in an array, join only when a newline arrives, and parse once.

### 16. Grid editor tab shows the full path
**Severity: low. Verified in VS Code (screenshot).**
`src/web-view/GridView.ts:26` sets `this.panel.title = document.fileName`, which is the absolute path. Tabs read
`c:\projects\...\sample.grid.json`, unlike every other editor. **Fix:** remove the line.

### 17. Multi-root workspaces always use the first folder as working directory
**Severity: low. Static.**
`RunningProcess.ts:248-252` uses `workspaceFolders[0]`, ignoring which folder contains the script.

**Manual repro:** open a two-folder workspace, run a script from the second folder that reads `./data.json`. It looks
in the first folder.

**Fix:** `vscode.workspace.getWorkspaceFolder(Uri.file(filePath)) ?? dirname`.

### 18. Python package claims Python ≥ 3.7 but needs 3.9
**Severity: low. Static (language rule).**
`pyproject.toml:10`. Class-body annotations such as `Optional[dict[str, list[str]]]`
(`commands/file_open.py:7`) are evaluated when the class is created, and `dict[...]` needs Python 3.9. On 3.7 and 3.8,
`import interactive_script_py` fails with `TypeError: 'type' object is not subscriptable`. (Annotations on
`self.x: ...` inside functions are not evaluated; I checked that on 3.12.)

**Fix:** `requires-python = ">=3.9"`.

### 19. Grid editor drops every message that is not `gridEditor.*` (latent)
**Severity: low. Verified (compiled code).**
`src/web-view/GridView.ts:70`. `BaseView.handleMessage` is an arrow-function **instance field**
(`BaseView.ts:73`), so `BaseView.prototype.handleMessage` is `undefined` and `?.call` does nothing. `view.ready`
(and anything else the grid webview might send later) is dropped. `out/src/web-view/GridView.js:67` shows the dead
call. There is no visible symptom today, because the grid webview only sends `view.ready` and `gridEditor.*`
(`webview-ui/src/components/GridView/GridViewModel.ts:51-234`).

**Fix:** make `handleMessage` a prototype method and call `super.handleMessage(message)`.

### 20. Webview hardening: no CSP, wide resource roots, unchecked `script.start`
**Severity: low. Verified (VS Code warning) and static.**
- **No CSP.** `BaseView.ts:207-225` builds the HTML without a `Content-Security-Policy`. VS Code logs
  `created a webview without a content security policy` in `exthost.log`.
- **Default resource roots.** `OutputView.ts:13-15` and `GridView.ts:27-29` replace the webview options with only
  `enableScripts`, so they fall back to the default roots (extension folder plus all workspace folders). The separate
  panel restricts them to `media/` (`BaseView.ts:167`).
- **Any path can be run.** `BaseView.ts:81-89` runs whatever path a webview sends in `script.start`, with no
  validation. One HTML-injection bug in the output webview, from script data shown in a grid or text block, would
  become "run any file on disk". This is the other review's area.

**Fix.**
- Add a nonce-based CSP.
- Set `localResourceRoots: [media]` everywhere.
- Accept `script.start` only for the panel's own `outputInput.filePath`.

---

## 2. Refactoring proposals

Only proposals that remove a class of bugs or real duplication are listed.

### A. Replace the stdout/stderr parser with a line reader
**Cost:** about 60 lines, half a day. **Fixes:** bugs 2 (extension side), 6 and 15.

Use `child.stdout.setEncoding("utf8")`, a `pending` string, `split(/\r?\n/)` that keeps the last fragment, and a
single `handleLine` that runs `JSON.parse` once. Do the same for stderr. Flush the tail on `close`.

Drop the multi-line command merge in `normalizeCommandLines`. No library needs it once PowerShell writes newlines, and
it is what lets one bad line swallow the rest. Listen to `close` instead of `exit`, and remove the 100 ms `setTimeout`
(`RunningProcess.ts:182-195`).

### B. A small process-launch module
**Cost:** about 1 day. **Fixes:** bugs 1, 3, 9, 10, 11, 14 and 17.

One function returns `{ executable, args, env, cwd }` per language:
- no shell;
- `.cmd` resolution on Windows;
- a project-local `ts-node`, or Node's own TypeScript support;
- a `pwsh` → `powershell.exe` fallback;
- `PYTHONUNBUFFERED`, `PYTHONIOENCODING` and `PYTHONUTF8`;
- the script's own workspace folder as `cwd`.

Stop and dispose kill the whole tree. `RunningProcess` then only manages the protocol.

While there, move `getPythonPath` (`src/utils/python-utils.ts:23`) from the deprecated
`settings.getExecutionDetails().execCommand[0]` to the Python extension's environments API, and pass the script's URI
so multi-root and per-folder interpreters resolve correctly.

### C. One protocol definition, a version handshake, and an unsubscribe message
**Cost:** 1-2 days. **Benefit:** ends the drift between libraries and the manual compatibility table
(`documentation/compatibility.md`).

The three libraries already differ:

| Gap | Where |
|---|---|
| No `clear`, `output.append/clear`, `on.console*` | PowerShell |
| Log methods accept only `[string]`, no styled text | PowerShell (`:203`) |
| `show.text_block` returns the raw command, not an updatable `TextBlock` | Python |
| No `ping` | Python |
| `conpleteWhenPromise` (typo, documented in `api.md:630`) vs `complete_when_task` | JS vs Python |

Concrete steps:
- Have each library send a first `hello` command with its protocol version, so the extension can warn about an
  incompatible library instead of misbehaving.
- Add `off.console.*` (bug 12).
- Add a correctly spelled `completeWhenPromise` alias.
- Generate or table-drive the PowerShell methods. The 1,315-line file is about 25 near-identical closures, so a fix
  like bug 2 has to be made 21 times.

### D. Clean up the BaseView lifecycle and message dispatch
**Cost:** half a day. **Fixes:** bugs 7, 8a and 19.

- Use prototype methods instead of arrow fields, so `super` works.
- Make the view lifecycle reset on every `resolveWebviewView`.
- Have `runFile` open the view and await `whenReady`.
- Replace the duplicated `if (isXCommand)` chains in `BaseView.handleMessage` (`:73-131`) and
  `RunningProcess.handleCommand` (`:382-430`) with one handler map. They already diverge: `file.exists` is handled
  only for webview messages, and `window.*` and `file.*` exist in both copies.

### E. Grid editor: version-aware synchronisation and unique untitled documents
**Cost:** a few hours. **Fixes:** bugs 5, 13 and 16.

Also replace the out-of-range `Range(0, 0, lineCount, ...)` in `GridView.ts:107` with a validated full-document range.

### F. Dependencies and tooling
| Change | Cost | Benefit |
|---|---|---|
| `vsce@2.15` → `@vscode/vsce` | minutes | the old package is deprecated (npm says so in `package-lock.json:1426`) and no longer updated |
| Drop `uuid`, use `crypto.randomUUID()` (extension and `shared/ViewMessage.ts`, so also the npm library) | minutes | 190 files and 401 KB fewer in the VSIX; one less runtime dependency for library users |
| Bundle the extension with esbuild | 1-2 h | single `out/extension.js`, faster activation, nothing from `node_modules` shipped |
| Python: drop `dateutil`, set `requires-python >=3.9`, add license metadata | minutes | fixes bugs 4 and 18 and the empty PyPI license field |
| `engines.vscode` → `^1.74` and remove the stale `activationEvents` | minutes | matches what VS Code already infers (see packaging) |

### G. CI
**Cost:** an hour.

Give each package its own release tags (`ext-v*`, `js-v*`, `py-v*`), build and upload the VSIX as a workflow artifact,
and use `npm ci`. See packaging below for why the current setup fails.

---

## 3. Packaging / Marketplace issues

- **Activation and engine mismatch.** `package.json` declares only `onCommand:interactiveScript.showGrid` but claims
  `engines.vscode ^1.70.0`. Activation events for contributed commands, views and custom editors are only inferred
  from VS Code 1.74 on. On 1.70–1.73 the Script UI view, the grid editor and Run never activate the extension. On
  current VS Code it works: the dev instance activated on `onCommand:interactiveScript.runScript`. Bump the engine to
  `^1.74`, or list `onView:interactiveScript.bottomPanel`, `onCustomEditor:interactiveScript.gridEditor` and the
  commands.
- **`.vscodeignore` misses nested source maps.** `*.map` does not match `out/**`. `vsce ls` lists 54 `.map` files.
  Use `**/*.map`. `shared_internal/*.ts` source ships too (only `shared/` is excluded).
- **What ships.** `media/` (1.1 MB) and `out/` ship correctly. `node_modules/anser` (needed) and `node_modules/uuid`
  (190 files, avoidable) ship as production dependencies. `doc/reviews/` and `tools/` (this review) and any `.vscode-test/` content
  would be packaged if left in the repo. Delete them, or add them to `.vscodeignore`, before the next `vsce package`.
- **`vsce`.** The `build` script uses the deprecated `vsce@2.15.0`; switch to `@vscode/vsce`.
- **Workflows.**
  - `publish-js.yml` builds and packages the VSIX, then discards it. Nothing publishes or uploads it.
  - Both workflows run on every `v*.*.*` tag. The libraries are versioned separately (1.0.7) from the extension
    (1.0.9 / 1.0.10-dev), so an extension release tag tries to publish unchanged libraries. `npm publish` then fails
    with "cannot publish over the previously published version" (static).
  - `publish-python.yml` asks for OIDC (`id-token: write`) but also passes a password token. Pick one; trusted
    publishing needs no secret.
- **PyPI metadata.** The published 1.0.7 has no `requires_dist` (bug 4), no license (`pyproject.toml:9` points at a file
  named `ISC`, which does not exist; the file is `LICENSE`), and an incorrect `requires_python >=3.7` (bug 18).
- **Undocumented prerequisites.** Global `ts-node` and PowerShell 7 are required but not documented (bug 9).
  `documentation/installation.md` is a stub.

---

## 4. Things that are fine

I checked these and found no problem:
- Request/response correlation by `commandId` in all three libraries (JS map, Python futures with
  `call_soon_threadsafe`, PowerShell matching both id and command).
- Responses that arrive after exit are dropped safely (`sendToProcess` checks `child`).
- Concurrent runs: separate panels each get their own `RunningProcess` keyed by view id, and the bottom panel refuses a
  second run.
- The `window.appInput` injection escapes `<`, so `</script>` in data cannot break out.
- File dialogs return `[]` or `""` on cancel.
- The configured argument arrays are not mutated across runs; repeated runs logged clean command lines.
- `&`, spaces and parentheses in Windows paths are handled.
- `output.progress` and `TextBlock` updates reuse the same `commandId` as intended.
- The npm package `interactive-script-js@1.0.7` lists its `uuid` dependency correctly.
- `handleColorCoding` maps ANSI colours without throwing on unknown codes.
