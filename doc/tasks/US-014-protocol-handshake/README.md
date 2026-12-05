# US-014: Protocol version handshake

**Epic:** [EPIC-003, task 3](../../epics/EPIC-003.md) · **Source:** [review §2 C](../../reviews/extension-and-libs.md) · **Status:** completed 2026-12-05

## Goal

Introduce a one-way, per-run protocol handshake so the host can warn when a library speaks a newer protocol. Preserve published clients and old extensions, retain the historical compatibility matrix, and do not bump any artifact version. US-015 lands afterward and adds `off.console.*` under the same protocol version 2; it must not require another handshake or version bump.

## Background

The review's §2 C identifies protocol drift and a manually maintained matrix; this task's repro is `tools/repro/e2e.js` with the fixtures described below, plus `tools/repro/compat/` for published clients. US-012 kept the JS CommonJS entry with an ESM-compatible default and lazy, reference-managed stdin; US-013 made PowerShell methods table-driven, added its progress and output parity, and added Python `TextBlock` updates and `ping`. Preserve those behaviors.

`shared/ViewMessage.ts` defines command names, IDs and `newMessage`; `shared/commands/ping.ts` illustrates a type, guard and factory, and `shared/commands/log.ts` provides the warning factory. `shared/constants.ts` supplies the wire marker. `RunningProcess.handleCommand` first tries `handleHostCommand` in `src/utils/hostCommands.ts`, then handles console and output commands, and otherwise forwards the message to the view. State belongs to a run, not the stateless host command map.

The old `OutputView.tsx` default branch stores unknown messages by ID; `OutputItem.tsx` initializes its content to null and has no matching renderer for `hello`. It can leave an empty output item, but displays no hello content and sends no reply. Thus a new library's one-way hello does not block an old extension; features unknown to that extension still cannot be promised to work. Old clients send no hello, which cannot be distinguished from a script without a library, so they receive no warning.

JS `handlers.ts` has three separate writes: `send`, `responseHandler.send`, and `subscribe`. Python `response_handler.send` and `subscribe` already call its module-level `send`; its reader is a daemon and its `command.py` serializes dataclasses. PowerShell's table methods and progress object's `_SendUpdate` both use `Write-UiCommand`; it emits compressed JSON with a newline. These are the insertion points, not module import or dot-sourcing.

## Implementation Plan

- [x] **Shared protocol:** create `shared/protocol.ts` exporting `PROTOCOL_VERSION = 2`. Add `"hello"` to `Command` in `shared/ViewMessage.ts`; create `shared/commands/hello.ts` with `HelloData`, `HelloCommand extends ViewMessage<HelloData>`, `isHelloCommand`, and a default factory using `newMessage("hello", data)` in the existing command pattern. Import directly; no barrel is required. Define `library` as `"js" | "python" | "powershell"`, and validate a nonempty string `commandId`, a positive safe integer protocol, an allowed library, and a nonempty string version; reject missing, null, wrong-type and malformed data without throwing. The guard validates the entire wire shape, not just the name. Before → after:

  ```ts
  // Before: no hello or protocol version
  // After, shared/protocol.ts:
  export const PROTOCOL_VERSION = 2;
  // shared/commands/hello.ts factory:
  return newMessage("hello", { protocol, library, version }) as HelloCommand;
  ```

  Keep the protocol number independent of npm, PyPI, extension and PowerShell release versions. Version 1 denotes pre-handshake clients; version 2 includes this hello and the later US-015 commands.

- [x] **Host:** in `src/code-runner/RunningProcess.ts`, reset a `helloSeen` flag at the start of every `run`. Intercept the command name before `handleHostCommand` and before the forwarding fallback. Consume *all* named `hello` messages, including malformed and duplicate messages, without reply or forwarding. Only the first valid one sets the flag; malformed ones do not consume the opportunity. For that first valid hello, send `commands.log.warn(...)` directly to the view only if its protocol exceeds `PROTOCOL_VERSION`. Exact text: `Interactive Script ${library} library ${version} uses protocol ${protocol}; update the Interactive Script extension.` One warning maximum per run, including when later hellos differ. No warning for equal or lower versions. Before → after:

  ```ts
  // Before
  if (handleHostCommand(commandObj, reply)) return true;
  // After, before existing dispatch (reply remains the existing callback):
  if (commandObj.command === "hello") {
      if (isHelloCommand(commandObj) && !this.helloSeen) {
          this.helloSeen = true;
          if (commandObj.data.protocol > PROTOCOL_VERSION) {
              const { library, version, protocol } = commandObj.data;
              this.view?.messageToOutput(commands.log.warn(
                  `Interactive Script ${library} library ${version} uses protocol ${protocol}; update the Interactive Script extension.`
              ));
          }
      }
      return true;
  }
  ```

  Do not change `src/utils/hostCommands.ts`; this handshake has per-run state. Raw invalid JSON continues through the existing parser's ordinary text handling; a parsed object named `hello` with invalid fields is silently consumed.

- [x] **JS:** in `interactive-script-js/src/handlers.ts`, route all three current `console.log(messageToString(...))` sites through one internal wire writer that emits a factory-created hello once immediately before the first ordinary message, then writes that message. Set the sent flag before the raw hello write and use a raw writer for hello, so it cannot recurse. Preserve request registration before writing, event flag, return values, ordering and US-012 stdin lifetime; no reader or output on import. Import `PROTOCOL_VERSION` from shared. Read the JS package's own `version` from `interactive-script-js/package.json` at runtime, not a copied version constant. The source handler is in `src/`, while compiled handler is in `dist/interactive-script-js/src/`: resolve the package root for both layouts (e.g. inspect appropriate ancestors for a package.json whose name is `interactive-script-js`), and verify the packed installation includes and reads the correct metadata; do not resolve the consuming project's package. Before → after:

  ```ts
  // Before: console.log(messageToString(message));
  // After:  writeCommand(message); // raw hello first, then raw message
  ```

  Keep `interactive-script-js/index.ts` public exports/module shape and package version unchanged.

- [x] **Python:** define `PROTOCOL_VERSION = 2` in `interactive-script-py/interactive_script_py/command.py`, with a comment pointing to `shared/protocol.ts`; add `hello` to the command literal and a serializable hello dataclass/data shape with the same wire keys. In `response_handler.py`, use `importlib.metadata.version("interactive-script-py")` at first send; catch `PackageNotFoundError` and use the explicit fallback `"unknown"` for source-only `PYTHONPATH` runs. No import-time output. Centralize the handshake in module-level `send`, which already covers both response paths; use a raw print helper with `flush=True` for the hello and ordinary command, and a separate lock around the check and both writes so simultaneous callers cannot interleave or duplicate the first hello. Do not use the response map lock recursively or await a hello reply. Before → after:

  ```python
  # Before: print(message_to_string(message), flush=True)
  # After:  under a wire lock, raw-print hello if needed, then raw-print message
  ```

  Keep reply mapping and `utils.py` decoding unchanged: hello is one-way and never needs a response mapping. Preserve daemon reader, EOF behavior, TextBlock and ping.

- [x] **PowerShell:** beside the `.NOTES Version: 1.0.1` block in `powershell_demo/interactive-script-ps.ps1`, define script-scoped protocol constant 2 (comment pointing to `shared/protocol.ts`) and library version constant `1.0.1`, kept in sync with `.NOTES` without changing it. At `Write-UiCommand`, write a `New-ViewMessage` hello via a low-level serialization/write helper before the first ordinary command; mark it sent before the raw write to prevent recursion. Use script-scoped state initialized on dot-source and preserve compressed JSON, newline, UTF-8 and method return values. Both table methods and progress creation/updates must pass through this path. Before → after:

  ```powershell
  # Before: serialize and Write-Host $Message
  # After: if first command, raw-write hello; raw-write $Message
  ```

  Dot-sourcing alone emits nothing. Avoid resetting the flag on ordinary method calls; verify a normal single dot-source produces one hello per process run.

- [x] **Drift check:** add dependency-free Node `tools/protocol-check.mjs`. Read the literal assignments in `shared/protocol.ts`, Python `command.py`, and the PowerShell file as text, require exactly one unambiguous integer for each, compare all three, print actionable file/value diagnostics and exit nonzero for missing, ambiguous or mismatched values. Do not import TypeScript or execute the libraries. Command-name reporting is optional and must not replace version validation.

- [x] **Repro tools:** `tools/repro/ps-parity/ps-parity.mjs` compares the current PowerShell file with the pre-epic
  one; make it drop `hello` commands from both streams before comparing (the old file never sends one), and say so in
  its header comment and in `tools/repro/compat/README.md`. Add the fake-library fixture for acceptance check 2 as
  `tools/repro/hello-newer.js` (raw wire writes, no library).

- [x] **Documentation:** rewrite `documentation/compatibility.md` around the handshake, warning, update-extension action, no-warning behavior for older libraries, and limitations with old extensions. Preserve the existing matrix exactly as a frozen “before the handshake” table, without new rows. Add a short Protocol version section to `documentation/api.md` with shape, one-way timing, version 1/2 and warning behavior; update `documentation/documentation.md` if its guide description needs alignment. Update library READMEs only where needed for the new behavior, including the Python source fallback. Do not advertise US-015 commands as already implemented.

## Concerns

- The warning detects a newer declared protocol, not whether every individual feature is supported. No hello is not proof of compatibility. The warning is informational and never stops the script.
- An installed Python distribution found by metadata may differ from source selected through `PYTHONPATH`; the required metadata lookup reports the installed distribution version if present. Test the fallback in an environment where metadata is absent. `"unknown"` is a valid nonempty version, not a release bump.
- A copied PowerShell file may be dot-sourced more than once; initialization on dot-source defines a new library instance. Normal runs must dot-source once. The host still accepts only the first valid hello in a run.
- No unresolved design questions. US-015 owns redirection unsubscribe and callback recursion; this task does not implement them.

## Acceptance Criteria

Claude runs the checks below; Codex's sandbox cannot spawn the required processes. No unit tests or test framework. Record actual commands and results in this task during implementation. Build with `npm run compile` and `npm --prefix interactive-script-js run build`; install the built JS package into the demo and repro locations as in [US-012](../US-012-js-module-and-lifetime/README.md), without tracked manifest or lockfile changes. Check the npm packed file list and run from an installed package as well as source layouts. No version changes.

1. Use `tools/repro/e2e.js` and small runnable fixtures for each library that exercise multiple commands, including first-command fire-and-forget, request and subscription paths for JS and Python, and first-command progress for PowerShell. Capture the raw wire stream and instrument the harness/host temporarily or with a focused repro driver to count entries to `handleCommand` and `view.messageToOutput` separately: exactly one valid hello enters the host before the first ordinary command, zero hellos reach the view, ordinary commands and replies work, and exit is successful. `e2e.js` only prints view messages and exits 0 on timeout, so absence from its output alone does not prove handling; explicitly assert counts, ordering, `script.stop`, exit code 0 and no `TIMEOUT`. Check importing JS/Python or dot-sourcing PowerShell alone produces no command; check JS request/subscription lifetimes remain correct. For Python also verify concurrent first sends and the source-only fallback; for JS check runtime package version in built/installed and source layouts.
2. Run a fake raw-wire library through `node tools/repro/e2e.js <fixture>`. Send a malformed hello, then two valid protocol-99 hellos and an ordinary log. Confirm exactly one `log.warn` with the exact wording above (using fixture library/version), no hello forwarded and normal log/exit. Also run equal/lower first valid hello followed by 99 (no warning), invalid-only (no warning), and two separate runs (state resets). Include invalid IDs, missing/wrong fields and noninteger protocol. Verify no reply to hello. Inspect the panel warning in the test instance as well.
3. Follow [compat/README.md](../../../tools/repro/compat/README.md): install npm/PyPI 1.0.7 in the gitignored scratch directory and extract PowerShell from `3a35ce8`, then run all three `compat-*` scripts via `e2e.js` with `REPLY=ok` and in the test instance. Each reaches its `compat … done` line and exit code 0 without warning. Ensure the fixtures use the published copies, not local builds. Exercise a new client against an old extension/webview if available; otherwise document the old forwarding/default/null-renderer code path and verify the hello is one-way.
4. Run `node tools/protocol-check.mjs`; verify success and, using temporary scratch copies or reversible edits restored immediately, verify mismatched and missing/ambiguous constants fail nonzero with useful diagnostics.
5. Start the isolated instance with `DEV_INSTANCE=epic3`, `DEV_CDP_PORT=9393`, `DEV_INSPECT_PORT=9394`. Run `demo/index.ts`, `python_demo/demo.py`, and `powershell_demo/demo.ps1` using the new local libraries; complete dialogs and verify normal output, progress and clean completion without a protocol warning. Check host handling/non-forwarding via instrumentation as above. Stop the instance even on failure. Run appropriate existing JS lifetime and PowerShell parity/burst/Unicode repros; account for the additional hello in wire comparisons rather than changing historical expected API behavior.

## Verification (Claude, 2026-12-05)

- Build: `npm run compile`, `npx tsc -p interactive-script-js` (and `--outDir tools/repro/.jslib`).
  `node tools/protocol-check.mjs` reports protocol 2 in all three places.
- Host (`e2e.js`): `tools/repro/hello-newer.js` (mode via `HELLO_MODE`, added by Claude because `e2e.js` passes no
  script arguments): `newer` shows exactly one `log.warn` "Interactive Script js library fixture-1 uses protocol 99;
  update the Interactive Script extension." and the ordinary log; `invalid-only`, `equal-then-newer` and
  `lower-then-newer` show no warning; no `hello` reaches the view in any mode; exit 0.
- Wire (each library run directly, stdout captured): exactly one `hello`, first, before the first ordinary command:
  JS installed build `{"protocol":2,"library":"js","version":"1.0.7"}`, JS `.jslib` source layout `version: "unknown"`
  (no package.json of the library above it), Python from source via `PYTHONPATH` `version: "unknown"`, PowerShell
  `1.0.1` both for a table method and for `show_progress` as the first command. Importing the JS or Python library or
  dot-sourcing the PowerShell file writes nothing.
- Regression: `node tools/repro/js-lifetime.mjs` passes; `js-lifetime-dialog.js`, `py-parity.py`,
  `ps-parity/new-members.ps1`, `js-console-unsubscribe.js` through `e2e.js` show no `hello`, no protocol warning, no
  timeout, exit 0; `ps-parity.mjs` still reports only the intended checkbox difference; `ps-burst.ps1` 303 lines.
- Old libraries (`tools/repro/compat/`, npm/PyPI 1.0.7, PowerShell 1.0.1): `compat … done`, exit 0, no protocol
  warning, both through `e2e.js` and in the test instance.
- Test instance (`epic3`): the warning fixture renders one yellow warn line; `demo/index.ts`, `python_demo/demo.py`
  and `powershell_demo/demo.ps1` run to exit 0 with all dialogs answered and no protocol warning in the panel.
- Docs: Claude restored the "Installing Older Extension Versions" section of `documentation/compatibility.md`, which
  the rewrite had dropped.
- Not verified: a new library against an old extension (no old VSIX installed); the old webview code path is described
  in Background. Python with an installed distribution (metadata path); only the source fallback was run.

## Files Changed

Planned: `shared/protocol.ts`, `shared/commands/hello.ts`, `shared/ViewMessage.ts`, `src/code-runner/RunningProcess.ts`, `interactive-script-js/src/handlers.ts`, `interactive-script-py/interactive_script_py/command.py`, `interactive-script-py/interactive_script_py/response_handler.py`, `powershell_demo/interactive-script-ps.ps1`, `tools/protocol-check.mjs`, focused runnable repro fixtures/driver under `tools/repro/` as needed, `documentation/compatibility.md`, `documentation/api.md`, and this task's checklist/results. `documentation/documentation.md` and library READMEs change only if needed for the described documentation.

No change: `shared/constants.ts`, `src/utils/hostCommands.ts`, webview `OutputView.tsx` and `OutputItem.tsx`, JS `index.ts` and `package.json`, Python `utils.py` and `pyproject.toml`, all three demo scripts, old compatibility fixtures and their published scratch copies, package/extension version numbers, or US-015 commands. No new demo is needed for this invisible internal command; all three existing demos verify ordinary behavior.

## Implementation notes

- Added the one-way hello to all three libraries, per-run host validation/warning, a text-only protocol drift checker,
  and the requested raw-wire warning fixture. Updated PowerShell parity to ignore hello and rewrote the compatibility
  guide while preserving its pre-handshake matrix.
- Updated the API guide and Python README with protocol behavior and the source-only `unknown` metadata fallback.
- No package or artifact versions changed. Command results here: `npm run compile`,
  `npm --prefix interactive-script-js run build`, `node tools/protocol-check.mjs`,
  `node tools/repro/e2e.js <fixture>`, and `node tools/repro/ps-parity/ps-parity.mjs` were not run because this
  sandbox cannot start Node, npm, Python or PowerShell. Package inspection and test-instance/demo acceptance checks
  were also not run; Claude will run the acceptance commands listed above. No unit tests or test frameworks were added.
