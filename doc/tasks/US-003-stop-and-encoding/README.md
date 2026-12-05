# US-003: Stop ends the script; UTF-8 and unbuffered Python/PowerShell I/O

## Goal

Complete E1, E3 and E11 from [EPIC-001](../../epics/EPIC-001.md): Stop and panel disposal end Windows script trees; Python dialogs do not hang on stdin EOF; Python and PowerShell exchange UTF-8; Python prints arrive promptly. The source is [extension-and-libs.md](../../reviews/extension-and-libs.md), bugs 1, 3 and 11.

## Background

`RunningProcess.run` launches a quoted command and arguments with `shell: true`. On Windows its child is the shell, so `stop` and the `isRunning` setter used by `dispose` currently kill the shell and can leave its interpreter running. `CodeRunner.stop` invokes `stop`; disposal also occurs when a view closes and after process exit. US-002 precedes this task and replaces the output reader and exit handling; apply the changes below by function name, preserving that reader and its `close`/flush lifecycle.

The Python `ResponseHandler` starts a daemon thread on import. It reads protocol lines from stdin, matches `commandId` to event callbacks or `(loop, future)` entries, and schedules future results on the owning event loop. EOF currently ends the thread without completing futures. `ui.dialog`, `ui.inline` and `ui.file` await those futures; ordinary `send` prints a JSON command with flush. The host writes newline-delimited JSON replies using Node's UTF-8 default. Python JSON output normally escapes non-ASCII, but plain `print` and stdin depend on the pipe encoding. PowerShell's `$OutputEncoding` alone does not configure `[Console]::In` or `Out`; `Wait-ForResponse` reads the former. JS uses `console.log` and Node UTF-8 streams; its readline closes on stdin end without resolving its pending promises, but an unresolved Promise alone does not keep Node running. No JS encoding change is needed.

## Implementation plan

- [x] In `src/code-runner/RunningProcess.ts`, add a private tree-stop helper and use it from both `stop` and the `isRunning` setter. Preserve the setter's context update, clearing of `this.child`, US-002's close handling, and `stop`'s normal exit notification. Replace the current calls:

  ```ts
  // before (both sites)
  this.child.kill("SIGKILL");
  // after
  this.killProcess(this.child);
  ```

  Add a per-instance `private killRequested = false;` and implement the helper along these lines:

  ```ts
  private killProcess = (child: cp.ChildProcessWithoutNullStreams) => {
      if (this.killRequested || child.exitCode !== null || child.signalCode !== null) return;
      this.killRequested = true;
      if (process.platform !== "win32" || !child.pid) {
          try { child.kill("SIGKILL"); } catch (error) { console.error("Stopping script failed", error); }
          return;
      }
      try {
          const killer = cp.spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
              windowsHide: true, shell: false, stdio: "ignore",
          });
          killer.on("error", (error) => {
              console.error("taskkill failed", error);
              try { child.kill("SIGKILL"); } catch (killError) { console.error("Stopping script failed", killError); }
          });
          killer.on("close", (code) => {
              if (code !== 0 && child.exitCode === null && child.signalCode === null) {
                  console.error(`taskkill exited with code ${code}`);
                  try { child.kill("SIGKILL"); } catch (error) { console.error("Stopping script failed", error); }
              }
          });
      } catch (error) {
          console.error("taskkill failed", error);
          try { child.kill("SIGKILL"); } catch (killError) { console.error("Stopping script failed", killError); }
      }
  };
  ```

  Guard the asynchronous `error` fallback against an already exited child as in the `close` callback; both events may follow a spawn failure, so make fallback idempotent. `child.kill` may return false when the process has gone; do not throw or prevent disposal. A failed `taskkill` fallback can only kill the shell, so log the failure rather than claim the tree was killed. Reset `killRequested` when assigning a newly spawned child if the class can be reused. Do not wait synchronously or call `dispose` from the helper; the existing lifecycle owns notifications and cleanup. Use PID as an argument, never concatenate the script path into a kill command.

- [x] In `RunningProcess.run`, retain existing command/argument quoting, working directory and `shell: true`; add only a Python-specific environment on top of the inherited environment:

  ```ts
  // before
  { cwd: workDirectory, shell: true }
  // after
  {
      cwd: workDirectory,
      shell: true,
      env: fileExtension === ".py"
          ? { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", PYTHONUNBUFFERED: "1" }
          : process.env,
  }
  ```

  These explicit Python values override inherited values for extension-launched Python, while retaining `PATH`, `PYTHONPATH`, virtual environment and other variables. Do not alter the US-002 stdout/stderr reader or add an npm dependency.

- [x] In `interactive-script-py/interactive_script_py/response_handler.py`, configure streams before the singleton starts its thread. Support replacement streams such as `io.StringIO` that have no `reconfigure`; do not close or wrap them. On streams that support it, set UTF-8 for both directions:

  ```py
  # before: response_handler = ResponseHandler()
  # after, immediately before singleton creation
  for stream in (sys.stdout, sys.stdin):
      reconfigure = getattr(stream, "reconfigure", None)
      if callable(reconfigure):
          reconfigure(encoding="utf-8")

  response_handler = ResponseHandler()
  ```

  If a stream cannot be reconfigured because it has already been read or is unsupported, catch `ValueError` and `io.UnsupportedOperation` per stream (import `io`); leave that stream intact. The spawn environment is the primary path for new extension + old Python library and ensures encoding before script imports. Do not change buffering at library import.

- [x] In the same Python file, make EOF a terminal state shared under `self.lock`, and fail waiting and subsequent requests with `EOFError("Interactive Script stdin closed")`. Do not synthesize a dialog cancel result or force `os._exit`: existing scripts can catch the exception and clean up. An uncaught exception exits a normal `asyncio.run` script. The change is local to transport, with no wire-format change. Sketch of the required transitions:

  ```py
  # __init__, before starting the thread
  self.stdin_closed = False

  # _read_stdin_thread: before
  for line in sys.stdin:
      self._handle_line(line.strip())
  # after
  try:
      for line in sys.stdin:
          self._handle_line(line.strip())
  finally:
      with self.lock:
          self.stdin_closed = True
          entries = list(self.command_map.values())
          self.command_map.clear()
      for entry in entries:
          if isinstance(entry, tuple):
              loop, future = entry
              try:
                  loop.call_soon_threadsafe(self._fail_if_pending, future)
              except RuntimeError:  # loop already closed
                  pass

  @staticmethod
  def _fail_if_pending(future):
      if not future.done():
          future.set_exception(EOFError("Interactive Script stdin closed"))
  ```

  In `send`, check `stdin_closed` and register the future in the same lock before printing; if closed, raise the same `EOFError` immediately. Remove the entry in a `finally` after awaiting, only if it still refers to that future, to handle cancellation or print failure. In `subscribe`, check the closed flag under the same lock before registering and raise the same error; EOF clears callback entries without calling them. In `_handle_line`, atomically pop one-shot entries under the lock, retain event callbacks, and schedule a helper that checks `future.done()` before `set_result` (ignore `RuntimeError` if its loop has closed). This prevents cancelled futures and EOF/response races from producing `InvalidStateError`. Keep callbacks and the existing message format unchanged. A response already removed from the map wins over a subsequent EOF; a request registered after EOF fails immediately.

- [x] In `powershell_demo/interactive-script-ps.ps1`, at the top beside the existing `$OutputEncoding`, configure the console streams with BOM-less UTF-8, compatible with Windows PowerShell 5.1 and PowerShell 7:

  ```powershell
  # before
  $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  # after
  $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  [Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
  ```

  Preserve US-002's changes to command line output. No protocol fields change.

## Concerns / Open questions

- **EOF behavior:** recommend `EOFError`, not a fake answer: callers can distinguish disconnect from user cancellation and use `finally` for cleanup. A script that deliberately catches it or has unrelated live work can continue; EOF cannot safely terminate arbitrary application work. JS's pending Promise remains unresolved on stdin end, but Node normally exits when no handles remain; copying that behavior would leave Python's running event loop hung. Existing successful replies remain unchanged.
- **Compatibility across releases:** new host environment fixes old Python libraries; stream reconfiguration and EOF handling help new Python libraries with old hosts. New PowerShell copies configure themselves even with an old host; old copied PowerShell libraries still need replacement for their console encoding. No protocol changes, handshake or JS change. Do not change release versions here; release ownership is epic-wide.
- **Kill failure and races:** `taskkill /T /F` is the epic decision; launch without a console and tolerate absent PID, already-exited process, spawn error and nonzero exit. Fall back to `child.kill` only while the child has not exited; report failure because descendants may remain. `shell: true` remains, including its existing quoting limitations; paths with spaces and non-ASCII must be verified rather than reworked in this task.
- **Python streams:** replacing or pre-reading standard streams can prevent `reconfigure`; preserve custom streams on failure. UTF-8 from the environment still applies to normal extension-launched streams. PowerShell verification on this machine uses the provided `pwsh.cmd` shim to Windows PowerShell 5.1, not PowerShell 7.

## Acceptance criteria

Build first with `npm run compile`: the repro harness imports compiled `out/` code. From the repository root on Windows run:

```powershell
node tools/repro/stop-kill.js tools/repro/long-running.js
node tools/repro/stop-kill.js tools/repro/long-running.py
node tools/repro/stop-kill.js tools/repro/py-dialog-pid.py
node tools/repro/py-stdin-closed.js
node tools/repro/e2e.js tools/repro/py-unicode-out.py
$env:REPLY = 'Привіт café'
node tools/repro/e2e.js tools/repro/py-unicode-in.py
node tools/repro/e2e.js tools/repro/ps-unicode.ps1
Remove-Item Env:REPLY
node tools/repro/timing.js tools/repro/py-buffered.py
```

All three stop runs report a real script PID, `script.stop`, and `script process after Stop + 8s: gone` (no `STILL RUNNING`). EOF repro reports `still running: false` after five seconds, with an `EOFError` traceback acceptable. Unicode output shows `print: café 100€` and `print: Привіт` without replacement characters or encoding errors; Python input logs `python received: Привіт café`; PowerShell logs `PS sends: Привіт café` and received character codes `1055,1088,1080,1074,1110,1090,32,99,97,102,233`. Both e2e input runs finish with `script.stop`, no `TIMEOUT` or uncaught host error. Timing prints steps 0, 1 and 2 near 0, 1.5 and 3 seconds respectively, rather than all at exit around 4.5 seconds. Harness scripts set `PYTHONPATH` to the source library and `tools/repro/pystub` (the latter supplies `dateutil` until US-004); e2e prepends `tools/repro/shim` to PATH. The EOF repro invokes `python` directly, independent of host environment settings.

Start the isolated VS Code instance with `node tools/dev-instance/index.mjs start` after compiling; stop it with `node tools/dev-instance/index.mjs stop` when finished. Run the long-running JS and Python scripts in the Script UI and use **Interactive Script: Stop Script**: confirm their printed PIDs are gone and heartbeat files stop changing. Run `py-dialog-pid.py`, stop while its dialog is waiting, and confirm its PID is gone. Run a long-running script in a separate output panel, close that panel, and confirm its PID and heartbeat stop. Check a Python and PowerShell dialog with `Привіт café`, plain Python Unicode output and timely `py-buffered.py` output in the UI. Run representative JS, Python and PowerShell demos, including a successful dialog response, to confirm normal operation. Repeat launch and stop with a script and working directory under a Windows path containing spaces and non-ASCII characters; verify Unicode file-dialog paths round-trip. Confirm a normal exit and repeated Stop/dispose do not crash the extension host. Inspect `node tools/dev-instance/index.mjs logs` for unexpected errors.

## Files changed

- `src/code-runner/RunningProcess.ts` — spawn environment and shared stop/dispose tree-kill helper only, on top of US-002.
- `interactive-script-py/interactive_script_py/response_handler.py` — stream encoding and EOF/future lifecycle.
- `powershell_demo/interactive-script-ps.ps1` — console encodings, on top of US-002.

No changes: `interactive-script-js/` (Node UTF-8 already; EOF comparison above), `shared/`, webview and protocol types (wire format unchanged), repro scripts, demos, dependency manifests, `doc/active-work.md`, and the epic. No unit tests or test framework; verification uses the repros, demos and VS Code instance. User-facing release documentation and versions are handled at epic completion/release.

## Verification (epic lead, 2026-12-05)

- `stop-kill.js` with `long-running.js`, `long-running.py` and `py-dialog-pid.py`: `script.stop` and "script process
  after Stop + 8s: gone" for all three. `py-stdin-closed.js`: `EOFError: Interactive Script stdin closed`, process ended.
- `e2e.js py-unicode-out.py`: `print: café 100€`, `print: Привіт`. `REPLY="Привіт café"`: Python received the text
  intact; PowerShell received char codes `1055,1088,1080,1074,1110,1090,32,99,97,102,233`. `timing.js py-buffered.py`:
  steps at 0.1 s, 1.6 s, 3.1 s (was all at exit).
- VS Code test instance: "Interactive Script: Stop Script" while `py-dialog-pid.py` waits on its dialog ends the run
  (exit code 1) and leaves no `python.exe`; closing a separate output panel while `long-running.js` runs stops its
  heartbeat and leaves no `node.exe`; Unicode in and out for Python and PowerShell; `python_demo/demo.py` and
  `powershell_demo/demo.ps1` complete. PowerShell verified on Windows PowerShell 5.1 (shim); PowerShell 7 not installed.
