# US-015: Console unsubscribe and callback guard

**Epic:** [EPIC-003, task 4](../../epics/EPIC-003.md) · **Status:** completed 2026-12-05 · **Source:** [review E12, bug 12](../../reviews/extension-and-libs.md#12-console-redirection-unsubscribe-loses-output-and-logging-inside-the-callback-loops-forever)

## Goal

Stop stdout and stderr redirection when their subscriptions are cancelled, and prevent synchronous output from a console callback from feeding back into the callback. Preserve compatibility and the script lifetime established by [US-012](../US-012-js-module-and-lifetime/README.md); retain PowerShell's deliberate lack of console redirection from [US-013](../US-013-library-parity/README.md).

## Background

`shared/commands/on-console.ts` defines event commands and `shared/commands/index.ts` registers factories. `RunningProcess` keeps one `onConsoleLog` and one `onConsoleError`; a later `on` replaces the previous command for that stream. `onLine` parses commands first, then redirects stdout or sends `log.log` to the panel; `onError` redirects stderr or sends `log.error`. `handleCommand` never clears either subscription today. E12's `tools/repro/js-console-unsubscribe.js` loses subsequent output; `tools/repro/js-console-loop.js` demonstrates feedback.

JS `interactive-script-js/index.ts` wraps callbacks through `responseHandler.subscribe`; `src/handlers.ts` removes callbacks on unsubscribe and closes the lazy reader and unrefs stdin only when its map is empty. An active subscription or pending request refs stdin. Command sends currently use `console.log`, which a guard must not intercept. Python's `ui.py` wraps callbacks; `commands/console.py` constructs subscriptions; `response_handler.py` invokes callbacks on a daemon reader thread, protects its map with a lock, and sends via `print` to stdout. The Python console demo also writes from another thread. Both console demos currently discard the unsubscribe handles.

**Dependency:** US-014 lands first. At planning time `shared/protocol.ts` and the US-014 task document are absent; assume US-014 supplies `PROTOCOL_VERSION = 2`, one-way `hello` immediately before each library's first command, and host handling. Inspect the landed implementation and preserve its send path. Version 2 already includes these off commands: add commands only; do not change the protocol version, hello logic, package versions or release artifacts.

## Implementation Plan

- [x] **Wire contract:** extend the command union in `shared/ViewMessage.ts` (or its US-014 replacement) with `off.console.log` and `off.console.error`. Add `shared/commands/off-console.ts` with typed no-data messages, combined and per-stream guards, and factories registered as `offConsole` in `shared/commands/index.ts`. Each factory takes the original subscription's `commandId` and reuses it as the off message's `commandId`; there is no data or extra subscription-ID field, reply, or event subscription. This identifies the subscription being ended while honoring the epic's no-data decision:

  ```ts
  // Before: only on.console.log with commandId A
  // After: { command: "off.console.log", commandId: A } with no data
  const off = commands.offConsole.log(subscriptionCommand.commandId);
  ```

- [x] **Host:** in `src/code-runner/RunningProcess.ts`, consume both off commands in `handleCommand` before generic webview forwarding. Clear only the corresponding stored subscription when its ID matches; ignore absent or mismatched IDs and leave the other stream untouched. Ordinary stdout/stderr then follow the existing panel paths:

  ```ts
  // Before: on-console only replaces the stored command.
  // After (illustrative; consume even when unmatched):
  if (isOffConsoleLogCommand(commandObj)) {
      if (this.onConsoleLog?.commandId === commandObj.commandId) this.onConsoleLog = undefined;
  } // analogous error branch
  ```

  Keep latest-wins semantics: if A then B subscribe to one stream, B gets later lines; cancelling A must not disable B, and cancelling B restores normal output rather than reviving A. Each library must retire A's local callback and lifetime hold when B replaces it, so stale A cannot keep Node alive. A later unsubscribe remains harmless and sends its off at most once. Coordinate registration, retirement and wire order, including concurrent Python callers; keep streams independent and do not invoke callbacks or perform blocking I/O while holding the map lock.

- [x] **JS unsubscribe:** in `interactive-script-js/index.ts` and `interactive-script-js/src/handlers.ts`, have each console handle send its matching off exactly once, remove its local callback and run the existing idle check. Retire superseded local subscriptions as above; preserve generic request/subscription behavior and US-014 hello ordering. Write off before releasing the last stdin hold, allowing stdout to flush naturally; do not force exit or unref stdout. Other requests and subscriptions still hold stdin. Before: unsubscribe only deletes the map entry; after: it also emits matching off once. An already executing callback may finish; queued events for removed IDs are ignored.

- [x] **JS guard:** wrap either console callback in `try/finally`, temporarily routing both `console.log` and `console.error` to the library's `log.log` and `log.error` commands. Preserve Node formatting of multiple arguments (e.g. `util.format`), and restore previous functions on return or throw, including nested invocation. Route all library protocol writes through an unguarded original stdout writer, including request, subscription, off and US-014 hello sends; otherwise `ui.log` from the guard recurses. Do not hold the guard across a returned promise: output after `await` is outside its synchronous extent. Before: callback `console.log(message)` returns as another event; after: it emits a panel log command once.

- [x] **Python unsubscribe:** add literals to `interactive-script-py/interactive_script_py/command.py` and no-data factories to `commands/console.py` reusing the on ID. In `ui.py` and `response_handler.py`, return an idempotent unsubscribe callable that removes its callback and sends the matching off once; implement replacement and independent streams as above. Preserve daemon-reader, pending-future, EOF and lock behavior. Serialize concurrent registration, replacement and unsubscribe so local state and wire order agree, without invoking user callbacks under the map lock.

- [x] **Python guard:** implement scoped thread-aware stream forwarding in `interactive-script-py/interactive_script_py/response_handler.py` or a helper used by `ui.py`. During either callback on the reader thread, route synchronous `print`, `sys.stdout.write` and `sys.stderr.write` to `log.log` and `log.error` commands. Other threads continue to write to original streams. Use per-thread guard state and stream proxies or an equivalent thread-safe design; restore state in `finally`, including on exceptions, and preserve stream properties and ordinary write/flush behavior. Buffer partial writes per stream/thread into lines and flush remaining callback output at scope exit, so `print`'s separate text and newline writes do not generate spurious lines. Protocol `send` must write complete serialized command lines to real stdout, bypassing the proxy, with synchronization preventing concurrent command interleaving; preserve US-014 hello ordering. Avoid recursive error reporting. Do not hold a guard across asynchronous work; the daemon reader lifetime is unchanged.

- [x] **Docs and demos:** update console sections of `documentation/api.md` with JS `.unsubscribe()` and Python returned callable examples, latest-wins behavior, the synchronous guard and post-`await` limitation, old-extension limitation, and PowerShell's existing no-redirection decision. In `demo/features/handle-console.ts` and `python_demo/features/handle_console.py`, retain both handles, unsubscribe after the intercepted phase and print distinct stdout and stderr markers that visibly return to the Script UI panel; preserve the no-subscription path and wait for background output to finish. Before: handles are discarded; after, e.g. `logSub.unsubscribe(); console.log("normal output restored");` and `unsubscribe_log(); print("normal output restored", flush=True)`.

- [x] Add executable `tools/repro/py-console-unsubscribe.py` covering unsubscribe and callback feedback on both streams, with bounded waits, explicit flushes and visible callback counts. Added `tools/repro/js-console-lifecycle.js` for replacement, idempotence, cross-stream guard and natural JS exit. These are runnable repros, not unit tests or a test framework. Record Claude's actual results during implementation.

## Concerns

- Reusing the subscription ID prevents a stale unsubscribe from clearing a newer subscription without adding wire data. Replacement is not a stack: the older handle is retired, never restored. Off is one-way, with no acknowledgement. Already in-flight output can be dropped; stdout commands and later stdout lines are ordered, but stderr and stdout are separate pipes, so an immediate stderr write can arrive before off. Demonstrate stderr restoration after allowing the host to process off; do not promise cross-pipe ordering.
- The synchronous guard covers both streams inside either callback, including cross-stream output. JS direct `process.stdout.write`/`stderr.write`, asynchronous continuations, Python writes by other threads, and output through independently saved stream references are outside its guarantee. Python proxies must not corrupt protocol or redirect unrelated threads. Callback exceptions restore guard state and retain existing exception behavior.
- Old libraries never send off, so their behavior is unchanged. A new library with an old extension sends unknown off commands to the old webview, which renders nothing; host redirection remains on as before. The new library removes its local callback, so later redirected lines can be dropped. US-014 hello has the same old-host forwarding behavior. No unresolved design decisions remain.

## Acceptance Criteria

Claude runs builds and runtime checks; Codex cannot spawn the required processes. No unit tests or test frameworks. Inspect output and record observations: `e2e.js` reports `TIMEOUT` but exits zero. Build the host with `npm run compile`, build the JS library as needed, and refresh the separate compiled copy used by both existing JS repros:

```powershell
npx tsc -p interactive-script-js --outDir tools/repro/.jslib
node tools/repro/e2e.js tools/repro/js-console-unsubscribe.js
node tools/repro/e2e.js tools/repro/js-console-loop.js
node tools/repro/e2e.js tools/repro/py-console-unsubscribe.py
```

- [ ] The first JS run shows `printed AFTER unsubscribe` as panel `log.log`; the loop run shows a bounded callback count (one for its one input) and callback output as a panel log, without timeout or runaway feedback. The Python repro shows the same for stdout and stderr, both callbacks bounded and post-unsubscribe markers visible as panel logs/errors.
- [ ] Inspect emitted commands: each handle sends its matching ID and stream off once even when called repeatedly; the new host consumes each off. Exercise A then B on each stream, cancel A then B, verify B receives output after A's cancellation and normal output returns after B's; also cancel B before A and verify no revival. Check simultaneous log/error subscriptions and cross-stream callback output, exceptions/restoration, multiline/partial writes, Python background-thread output and protocol commands issued from callbacks. Allow for stderr pipe ordering above.
- [ ] With an open stdin pipe and no forced exit, verify a JS active console subscription keeps the child alive, unsubscribe permits natural exit 0 with final off and output delivered, and another active subscription or pending dialog still keeps it alive. Check a new subscription after idle and repeated unsubscribe. Python's daemon reader must not keep the process alive.
- [ ] Follow `tools/repro/compat/README.md` to run published npm/PyPI 1.0.7 and PowerShell 1.0.1 fixtures against the new host, including test-instance runs. Each ends with `compat … done` and exit 0. Verify old JS unsubscribe still leaves host redirection in place. Run new-library fixtures against an old extension/host and confirm unknown hello/off render nothing and redirection remains on; successful exit alone does not prove restored output.
- [ ] Build/install the current JS library for the demo. Set `DEV_INSTANCE=epic3`, `DEV_CDP_PORT=9393`, `DEV_INSPECT_PORT=9394`, and start `node tools/dev-instance/index.mjs start`. Run `demo/features/handle-console.ts` and `python_demo/features/handle_console.py`, choosing both subscribed and unsubscribed paths; observe captured lines in the OUTPUT channel and subsequent stdout/stderr markers in the Script UI panel. Inspect logs, then stop with `node tools/dev-instance/index.mjs stop` using the same environment, including on failure.

## Verification (Claude, 2026-12-05)

- Build: `npm run compile` failed strict type checking at first (`RunningProcess.ts`: after the
  `isOffConsoleLogCommand` guard the `else` branch narrowed to `never`, because both guards return the same type;
  tsc still emitted). Claude replaced the inner guard with a comparison of `command`. Host, `webview-ui` (`tsc -b`)
  and the JS library compile clean.
- Claude changed the Python guard to install the `sys.stdout` / `sys.stderr` proxies on the first console
  subscription instead of at import, so scripts that never subscribe keep their original stream objects.
- Host (`e2e.js`, `.jslib` refreshed): `js-console-unsubscribe.js` shows "printed AFTER unsubscribe" as a panel
  `log.log` (E12a fixed); `js-console-loop.js` reports "callback was called 1 times for 1 console.log in 2 s" (was
  87,075; E12b fixed); `py-console-unsubscribe.py`: callback counts stdout=1, stderr=1, callback output in the panel,
  both post-unsubscribe markers visible; `js-console-lifecycle.js`: replacement (first=0, latest=1), idempotent
  unsubscribe, cross-stream guarded output in the panel, normal stdout/stderr after the final unsubscribe, natural
  exit 0 without `process.exit`.
- stderr ordering: stderr is a separate pipe from the stdout command stream, so a stderr write made right after
  subscribing or unsubscribing can overtake the command (the first runs of `py-console-unsubscribe.py`,
  `js-console-lifecycle.js` and the Python demo lost or misrouted exactly those lines). Claude added a short wait
  before such writes in the fixtures and both console demos, and documented the limitation in
  `documentation/api.md`.
- `js-import-ts.ts` captured progress updates by patching `console.log`; the library now writes commands to the real
  stdout (required by the guard), so Claude moved those wire checks into `js-lifetime.mjs`, which reads the child's
  stdout. `node tools/repro/js-lifetime.mjs` passes; both tsc interop builds of the fixture pass.
- Regression: `compat-*` (npm/PyPI 1.0.7, PowerShell 1.0.1) exit 0; `ps-parity.mjs` unchanged (only the intended
  checkbox difference); `protocol-check.mjs` OK; `hello-newer.js` one warning; `py-parity.py`, `py-buffered.py`,
  `py-unicode-in.py`, `py-unicode-out.py` pass.
- Test instance (`epic3`): `demo/features/handle-console.ts` and `python_demo/features/handle_console.py` with
  "Yes": captured lines go to the OUTPUT channel, the JS callback's own `console.log` / `console.error` appear in the
  panel as "consoleLog callback: …", both "restored after unsubscribe" markers and the later process output appear
  in the panel, exit 0. `demo/index.ts`, `python_demo/demo.py` and `powershell_demo/demo.ps1` still run to exit 0.
- Not verified: a new library against an old extension (no old VSIX installed).

## Files Changed

Expected implementation: `shared/ViewMessage.ts` (or US-014's command definition), new `shared/commands/off-console.ts`, `shared/commands/index.ts`, `src/code-runner/RunningProcess.ts`, `interactive-script-js/index.ts`, `interactive-script-js/src/handlers.ts`, `interactive-script-py/interactive_script_py/command.py`, `commands/console.py`, `ui.py`, `response_handler.py` and a helper if needed; `documentation/api.md`, `demo/features/handle-console.ts`, `python_demo/features/handle_console.py`, new `tools/repro/py-console-unsubscribe.py` and any focused executable repros needed for acceptance. Update this task document during implementation.

No change: webview code (host consumes off), PowerShell library and demos (no console subscription), US-014 hello/version logic and `shared/protocol.ts`, `documentation/compatibility.md`, package versions, release files, existing JS repros and `tools/repro/e2e.js`. `tools/repro/.jslib` is generated scratch output, not a source change.

## Implementation notes

- Added no-data, same-ID off.console.* commands and host-side stream-specific cancellation. JS and Python retire replaced callbacks, make unsubscribe idempotent and preserve hello-first wire ordering. Both callback guards route synchronous callback output to the panel; Python uses per-thread stream buffers and real stdout for protocol writes.
- Updated API documentation and console demos, and added Python and JS lifecycle repro fixtures. No version or PowerShell changes were made.
- Did not run builds or runtime checks because this sandbox cannot start Node, npm, TypeScript or Python. The acceptance criteria remain for Claude to run and record.
