# US-002: Line reader for script output; PowerShell writes one command per line

## Goal

Fix output loss and chunk-dependent parsing in [EPIC-001](../../epics/EPIC-001.md), roadmap E2, E6 and E15: [extension and libraries review](../../reviews/extension-and-libs.md) bugs 2, 6(a–e), 15 and refactoring A. Keep the change local to output reading and the PowerShell writer.

## Background

`src/code-runner/RunningProcess.ts` decodes each Buffer separately. `onStdout` splits every chunk, passes incomplete plain lines through, and `normalizeCommandLines` joins subsequent lines until command JSON parses; `handleCommand` parses it again. A malformed command therefore consumes later lines. `onStderr` trims each chunk, destroying indentation. `exit` starts a 100 ms timer that may dispose the process before streams finish. Repeatedly concatenating and reparsing a large pending command can be quadratic. `tools/repro/harness.js` loads the compiled `out/` code with a VS Code stub, so compile before running the repros.

The marker is `[>-command-<]` (`shared/constants.ts`). JS `interactive-script-js/src/utils.ts` serializes with `JSON.stringify`, and `src/handlers.ts` uses `console.log`; Python `interactive-script-py/interactive_script_py/command.py` uses `json.dumps`, and `response_handler.py` uses `print(..., flush=True)`. Both serializers escape embedded newlines, so each command occupies one physical line. Host replies already use one JSON line, read by JS `readline`, Python's stdin line loop, and PowerShell `Wait-ForResponse`. The repository search found no producer requiring multi-line command merging; custom third-party pretty-printed commands are not supported by the new reader. The PowerShell file currently emits 21 `Write-Host ... -NoNewline` writes, including progress updates and waiting dialogs.

The epic requires splitting old PowerShell commands glued together on a physical line, never joining physical lines. Old PowerShell dialogs write a complete command without a newline and then wait for a reply. After a short stdout idle interval, scan the current unterminated physical line and dispatch its complete command prefix without waiting for a newline. The old extension already accepts the new library's newline-terminated commands.

## Implementation plan

- [x] Add `src/code-runner/LineReader.ts`. Give each stream its own `StringDecoder("utf8")`, fragment array and callback. `write(Buffer)` decodes incrementally, scans only the newly decoded text for `\n`, appends slices to the array, and joins once per complete line. Strip exactly one trailing `\r` before each newline; preserve all other whitespace and blank lines. `end()` calls `decoder.end()`, processes its decoded tail with the same scanner, then emits a nonempty final unterminated line once. Clear fragments after emission. Do not repeatedly join, scan or parse the whole pending line for each chunk.

  ```ts
  // Before: data.toString().split("\n") per data event
  // After, in outline:
  const text = this.decoder.write(data);
  // scan text for newlines; push each slice, join fragments at a newline,
  // remove one terminal CR and invoke onLine; retain the trailing slice.
  ```

  Expose an explicit pending-tail API for idle dispatch: `takeTail(): string` joins and removes the pending decoded fragments, and `restoreTail(tail: string): void` restores the unconsumed suffix as the current line's fragments. These methods do not end a line, reset the decoder, or emit callbacks. Use them synchronously so no data event can interleave between taking and restoring the tail.

  ```ts
  const tail = stdoutReader.takeTail();
  const consumed = dispatchCompleteCommandPrefix(tail);
  stdoutReader.restoreTail(tail.slice(consumed));
  ```

- [x] In `src/code-runner/RunningProcess.ts`, remove `unprocessedLine` and `normalizeCommandLines`; instantiate independent readers for stdout and stderr for each run, calling existing `onLine` and `onError`, respectively. Keep `onStdout` and `onStderr` as Buffer callbacks so the existing repros can feed them, and avoid stale reader state on another run. Preserve console subscription routing and color processing. Listen for both `exit` and `close`: remember the exit code and allow 500 ms for close before finishing with that code. Close cancels the timer and finishes normally. Flush both readers before the stop notification and disposal, handle finishing only once, and avoid dispatch after disposal. Clear the timer on disposal and at the start of each run. Do not touch spawn, environment, stop, kill or stdin behavior.

  ```ts
  // Before
  this.child.on("exit", this.onExit); // onExit waits 100 ms
  // After
  this.child.on("exit", this.onExit); // arm the close grace timer
  this.child.on("close", this.onClose); // or finish when the timer expires
  ```

- [x] In `src/code-runner/RunningProcess.ts`, put a named `STDOUT_IDLE_FLUSH_MS = 50` constant in one commented constants block at the top of the file. After each stdout data event, cancel and rearm one timer; on idle, take the stdout reader's pending tail and run the same string-aware scanner used for completed lines only if the tail starts with the marker after optional leading whitespace. Dispatch every complete marker-plus-object prefix in order, consume exactly the characters belonging to those dispatched segments (including their leading/inter-command whitespace), and restore any remaining suffix. If the first object is incomplete or invalid, consume nothing and leave the entire tail pending. A later newline still ends the same physical line; never join it with a later line. Rearm only on a new stdout data event, so a continuously streaming large command is not repeatedly scanned per chunk. Cancel the timer before flushing on close and on disposal, and reset it for each run. Only stdout runs this scanner and timer; stderr remains plain line processing.

- [x] In `src/code-runner/RunningProcess.ts`, process each completed stdout line independently. For a line beginning with the marker, recognize each adjacent marker-delimited JSON object, dispatch each in order and preserve any trailing plain text as a log. Find the end of an object with a single forward scan tracking nesting of `{}` and `[]`, quoted strings and backslash escapes; markers or braces inside JSON strings are data, not delimiters. Skip whitespace between marker and object. Parse each extracted object exactly once with `JSON.parse`, then pass the parsed object to the existing command dispatch branches. A malformed segment is emitted as text or an error and processing resumes at the next marker outside a string when identifiable, or at the next physical line; never buffer it across lines. A non-command line is passed unchanged to `onLine`'s normal log/subscription path. A parsed object without `command` remains text, as today. Do not split ordinary text merely because it contains a marker.

  ```ts
  // Before: normalizeCommandLines parses, then handleCommand(line) parses again
  // After: scan one physical line -> JSON.parse(candidate) once -> handleCommand(object)
  ```

  The scanner must not treat a marker inside a JSON string as a boundary; preserve a suffix after the last complete object (case 4 of `chunking.js`). In malformed, unbalanced JSON, recovery at the next physical line is mandatory; recovery at an ambiguous embedded marker is best effort. No global `split(commandLine)` or repeated whole-line parse attempts.

- [x] In `powershell_demo/interactive-script-ps.ps1`, introduce one helper near `New-ViewMessage` that serializes a message with the existing `-Compress -Depth 10` and writes a newline. Replace every one of the 21 serialization/write pairs, including `_SendUpdate`, log, dialog, inline, show, window and file methods, with the helper; keep command IDs, payloads, waits and return values unchanged. Remove stale `-NoNewline` comments. Keep the existing encoding setup untouched (US-003 owns console encoding).

  ```powershell
  # Before
  $payload = ConvertTo-Json -InputObject $commandMessage -Compress -Depth 10
  Write-Host "[>-command-<] $payload" -NoNewline
  # After
  Write-UiCommand $commandMessage
  # Helper body: $payload = ConvertTo-Json -InputObject $Message -Compress -Depth 10
  #              Write-Host "[>-command-<] $payload"
  ```

## Concerns / Open questions

- **Old copied PowerShell libraries:** split glued commands as above, including a last unterminated line on close. The stdout idle flush dispatches complete unterminated commands while old dialogs wait, without joining physical lines. New PowerShell lines remain compatible with older extensions.
- **Markers in data and malformed JSON:** use the string-aware scanner; never split marker text within a valid JSON string. Keep malformed text visible and let later physical lines proceed. This also avoids discarding plain text following a valid old command.
- **Large output and line endings:** accumulate fragments rather than rebuilding pending strings; one parse per candidate. Preserve spaces and blank lines, remove CR only as part of CRLF, and flush final tails before stop. Stdout and stderr order relative to each other is not guaranteed by separate pipes.
- **Inherited output pipes:** a descendant can keep stdout or stderr open after the child exits. Wait up to 500 ms for close, then flush the available tails and finish; output arriving after disposal is ignored. US-003 addresses stopping the process tree.
- **Windows and encoding:** do not alter launch arguments or paths; verify a path with spaces and non-ASCII characters. Split UTF-8 bytes are handled by the decoder, but making PowerShell 5.1 and Python actually emit UTF-8 is US-003, so do not assert that unrelated encoding issue is solved here.

## Acceptance criteria

Run from the repository root in PowerShell. Repros print diagnostics rather than asserting exit status; inspect their output. Compile first, because the harness imports `out/`:

```powershell
npm run compile
node tools/repro/chunking.js
node tools/repro/count-output.js tools/repro/big-output-exit.js
$env:BUSY='20'; node tools/repro/e2e.js tools/repro/ps-burst.ps1; Remove-Item Env:BUSY
$env:BIG_N='400000'; node tools/repro/big-command-timing.js; Remove-Item Env:BIG_N
```

- `chunking.js`: case 1 gives one `Hello, world`; cases 2 and 3 preserve `Привіт` and `Ціна: 100€`; case 4 dispatches `first`, `second`, then logs `plain`, `later output 1`, `later output 2`; case 5 shows the malformed line or a parse error, then line A, the valid command and line B; case 7 has whole traceback lines with original indentation and no CR. No later output is held. Case 6 deliberately never closes its fake child and prints its summary synchronously, before the idle timer fires: additionally use a temporary interactive Node harness with a fake child to wait beyond the idle interval and confirm the unterminated stdout command is dispatched once; feed an unterminated stderr line, drive `onClose`, and confirm the stderr tail appears once before `script.stop` with no duplicate command. Also feed CRLF split between chunks, blank lines, a marker inside a JSON string, and malformed line followed by a valid line; verify preservation and recovery. Do not add a test framework or permanent unit tests.
- `count-output.js`: `lines received: 100000 / 100000, LAST LINE received: true; fragments: 0` before stop, including when repeated with `$env:BUSY='1'` (remove it afterwards). The final line and both stream tails precede stop.
- The PowerShell burst prints all 300 numbered messages in order, `plain output after the burst`, `finished`, and `script.stop`, with no `TIMEOUT` or held output. `e2e.js` prepends `tools/repro/shim/pwsh.cmd`, which runs Windows PowerShell 5.1; PowerShell 7 is not installed.
- Verify an old copied library's waiting dialog using a temporary directory outside the repository. The following makes the old library from `HEAD`, writes a small caller beside it, then runs it with the shim and a simulated answer:

  ```powershell
  $env:OLD_PS_DIR = (@'
  const fs = require('fs'), os = require('os'), path = require('path');
  const cp = require('child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactive-script-old-'));
  fs.writeFileSync(path.join(dir, 'interactive-script-ps.ps1'), cp.execFileSync('git', ['show', 'HEAD:powershell_demo/interactive-script-ps.ps1']));
  fs.writeFileSync(path.join(dir, 'dialog.ps1'), '. "$PSScriptRoot\\interactive-script-ps.ps1"\n$answer = $ui.dialog_confirm("Proceed?")\nWrite-Output ("answer=" + $answer.result)\n');
  console.log(dir);
  '@ | node)
  $env:REPLY='yes'
  node tools/repro/e2e.js (Join-Path $env:OLD_PS_DIR 'dialog.ps1')
  Remove-Item Env:REPLY
  Remove-Item -LiteralPath $env:OLD_PS_DIR -Recurse -Force
  Remove-Item Env:OLD_PS_DIR
  ```

  Expect `input.confirm`, `answer=yes`, an exit message and `script.stop`, with no `TIMEOUT`; the old dialog is answered before its process exits.
- The 400,000-row timing repro emits one `output.grid` report (about 33 MB) and stops. Compare elapsed blocked time with the review's 4.2 s baseline on the same machine; it should be substantially lower, and doubling rows should not approach four times the processing time. Run also with `$env:BIG_N='200000'`; remove the variable afterwards. This is a performance observation, not a fixed cross-machine time threshold.
- Start `node tools/dev-instance/index.mjs start` after compiling. In the isolated Extension Development Host, run `demo/index.ts`, `python_demo/demo.py`, and `powershell_demo/demo.ps1` using Interactive Script; exercise representative log, progress, grid, dialog and file commands, answer dialogs, and check output appears before the exit message. Run `tools/repro/ps-burst.ps1` and `tools/repro/big-output-exit.js` in the Script UI; confirm the burst and final line appear before exit. Repeat a representative script from a Windows directory with spaces and non-ASCII characters and verify the correct script runs and its output remains intact where its runtime emits UTF-8. If using PowerShell 5.1 in the instance, prepend the shim directory to PATH before starting it. Check instance logs for errors and run `node tools/dev-instance/index.mjs stop` when finished.

## Files changed

- `src/code-runner/LineReader.ts` — new local stream line reader.
- `src/code-runner/RunningProcess.ts` — reader integration, single-parse dispatch, close lifecycle.
- `powershell_demo/interactive-script-ps.ps1` — shared newline-terminated command writer.
- `doc/tasks/US-002-line-reader/README.md` — this plan and implementation checklist.

No changes needed to `shared/` protocol types/constants, `webview-ui/`, `interactive-script-js/`, `interactive-script-py/`, user documentation, demos or `tools/repro/`: the wire fields stay the same and existing writers already emit lines. No spawn, environment, kill, encoding configuration, dashboard or epic changes in this task. No unit tests or test framework.

## Verification (epic lead, 2026-12-05)

- `chunking.js`: cases 1–5 and 7 as expected (split lines and UTF-8 joined, glued PowerShell commands split, malformed
  line no longer swallows later output, stderr indentation kept). `count-output.js big-output-exit.js`: 100000/100000,
  0 fragments (also with `BUSY=1`). `BUSY=20 e2e.js ps-burst.ps1`: all 300 messages, then the trailing output and
  `script.stop`. `big-command-timing.js`: 16.6 MB blocked 0.02 s, 33.4 MB 0.04 s (review baseline 1.1 s / 4.2 s).
- Old PowerShell copy (`git show HEAD:powershell_demo/interactive-script-ps.ps1`, `-NoNewline` writes) with
  `dialog_confirm.ps1`: both dialogs answered and the script finished, so the idle flush keeps old copies working.
- Found during verification and fixed: listening only to `close` left the panel "running" after Stop while a
  grandchild still held the pipes (Python demo). The host now finishes `CLOSE_AFTER_EXIT_GRACE_MS` after `exit`.
- VS Code test instance: `demo/index.ts` (through a scratchpad `ts-node` stand-in, since `ts-node` is not installed),
  `python_demo/demo.py`, `powershell_demo/demo.ps1`, `ps-burst.ps1` and a script under a path with spaces and Cyrillic
  ran to `script.stop` with dialogs answered; screenshot checked. PowerShell ran as Windows PowerShell 5.1 through
  `tools/repro/shim/pwsh.cmd`; PowerShell 7 is not installed.
