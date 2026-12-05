# EPIC-003: Protocol and libraries (roadmap phase 3)

**Status:** completed 2026-12-05 · **Started:** 2026-12-05 · **Roadmap:** [Phase 3 — Protocol and libraries](../roadmap.md#phase-3--protocol-and-libraries)

## Goal

Stop the drift between the three client libraries and the extension: the JS library works under Node's native
TypeScript/ESM and a script ends after its last line, the PowerShell and Python libraries reach parity with the JS
library, every library announces its protocol version so the extension can warn about a library that is newer than
it, and console redirection can be switched off again.

## Scope

| Roadmap item | Source ([extension-and-libs.md](../reviews/extension-and-libs.md)) | Task |
|---|---|---|
| JS default import under native Node ESM/TypeScript | EPIC-002 finding (US-008) | US-012 |
| A JS-library script ends after its last line | EPIC-002 finding | US-012 |
| Correctly spelled `completeWhenPromise` alias | §2 C | US-012 |
| Parity: PowerShell `clear`, `output.append/clear`, styled log text; Python updatable `TextBlock` and `ping` | §2 C table | US-013 |
| Table-driven PowerShell methods | §2 C, bug 2 | US-013 |
| One protocol definition in `shared/`, `hello` with the protocol version, warning for an incompatible library | §2 C | US-014 |
| Replace `documentation/compatibility.md`'s manual table with the handshake | §2 C | US-014 |
| `off.console.*` so `unsubscribe()` works; guard against logging inside the console callback | bug 12 (E12), §2 C | US-015 |

Out of scope: tooling and CI (phase 4: `@vscode/vsce`, esbuild, `uuid` removal), every webview migration step, and
releasing. No version is bumped in this epic (extension, npm, PyPI, PowerShell file); the user releases at the end of
the roadmap.

## Task breakdown

Ordered by shared files. US-012 changes only the JS library; US-013 only the PowerShell and Python libraries, so the
two run in parallel. US-014 then touches every side (host, all three libraries, docs), and US-015 builds on the
handshake and the reworked libraries.

1. **US-012 — JS library: native ESM default import, script lifetime, `completeWhenPromise`.**
   `import ui from "interactive-script-js"` gives the `ui` object under ts-node, plain `node` with type stripping
   (ESM) and `require`; named exports keep working. A script ends after its last line when no request is pending and
   no subscription is active. Verify: `demo/index.ts` on plain Node 24 in the test instance; a script without
   `process.exit` ends with exit code 0; a pending dialog still keeps it alive.
2. **US-013 — Library parity; table-driven PowerShell.** The PowerShell methods come from one table instead of ~25
   copied closures; PowerShell gains `clear`, `output.append/clear` and styled log text; Python's `show.text_block`
   returns an updatable `TextBlock`, and Python gains `ping`. Verify: `powershell_demo/demo.ps1` and
   `python_demo/demo.py` in the test instance, the PowerShell burst/Unicode repros, the old (pre-epic) PowerShell
   demo against the new file where the API is unchanged.
3. **US-014 — Protocol version handshake.** `shared/protocol.ts` holds the protocol version and the `hello` command;
   each library sends `hello` before its first command; the host handles it (never forwarded to the webview) and
   warns once per run when the library's protocol is newer than its own. `documentation/compatibility.md` explains
   the handshake. Verify: all three demos; a fake `hello` with a higher protocol shows the warning; the published
   libraries (npm/PyPI 1.0.7, PowerShell 1.0.1) still run against the new extension.
4. **US-015 — Console redirection: `off.console.*` and the callback guard.** `unsubscribe()` sends
   `off.console.log` / `off.console.error`; the host stops redirecting; output written by the callback itself is not
   redirected back into the callback. Verify: `tools/repro/js-console-unsubscribe.js` and `js-console-loop.js` pass;
   a Python equivalent; old libraries still run.

## Decisions

- **JS module shape (US-012).** The CommonJS build stays the main entry (ts-node and `require` users see no change).
  Native ESM `import ui from` must yield the `ui` object and `import { Progress } from` must keep working; the exact
  mechanism (an ESM wrapper behind a package `exports` map, or a CommonJS `module.exports` that carries `default`) is
  chosen in US-012 against these cases: ts-node with and without `esModuleInterop`, plain `node` `.ts` and `.mjs`,
  `require`, deep imports of `dist/…` if any user could have them.
- **Script lifetime (US-012).** A JS-library script behaves like any Node program: a pending request (an awaited
  dialog) or an active subscription (console redirection) keeps it alive; nothing else does. With neither, the
  library's stdin reader must not hold the event loop, so the script ends after its last line. `unsubscribe()` lets a
  script with a console subscription end. Python already ends (its reader is a daemon thread) and PowerShell reads
  stdin only while waiting for a reply; neither changes.
- **`completeWhenPromise` (US-012).** Added as the documented name; `conpleteWhenPromise` stays as a deprecated alias
  that calls it. Python keeps `complete_when_task`.
- **PowerShell console redirection (US-013).** Not added. The PowerShell library is synchronous: it reads stdin only
  inside a blocking wait for a reply, so a redirected line could reach the callback only during the next dialog, long
  after it was written. Documented as a deliberate difference in `documentation/api.md` and the PowerShell section.
- **PowerShell styled text (US-013).** Log methods accept what `UiText` accepts in the other libraries: a string, an
  object with `text` and optional `styles` (hashtable or `PSCustomObject`), or an array of these. A plain string
  still works exactly as before.
- **PowerShell table (US-013).** One data table (method name → command, default data shape, whether a reply is
  awaited) drives the `$Ui` members; method names, parameter names and return values stay as documented today, so
  existing scripts keep working. The file stays one dot-sourceable `.ps1` that users copy.
- **Protocol version (US-014).** `PROTOCOL_VERSION = 2` in `shared/protocol.ts`. Version 1 means a library without
  `hello` (npm/PyPI ≤ 1.0.7, PowerShell ≤ 1.0.1); it gets no warning, since a missing `hello` cannot be told apart
  from a script that does not use a library. Python and PowerShell hold the same constant with a comment pointing at
  `shared/protocol.ts`; a check script reports a mismatch. Version 2 covers everything this epic adds to the wire
  (`hello` and `off.console.*`), since the libraries are released together at the end of the roadmap.
- **`hello` command (US-014).** `{ command: "hello", commandId, data: { protocol, library, version } }`, where
  `library` is `"js"`, `"python"` or `"powershell"` and `version` the library's own version as read from its package
  metadata (or the PowerShell file's constant). Sent once, by the library, immediately before its first command (not
  at import, so importing the library prints nothing). One-way: the host does not reply and no library waits, so a
  new library still works with an old extension (an old extension forwards the unknown command to the webview, which
  renders nothing for it).
- **Warning (US-014).** When `hello.protocol` is greater than the host's `PROTOCOL_VERSION`, the panel shows one
  `log.warn` line per run that names the library, its version and the action ("update the Interactive Script
  extension"). `hello` is never forwarded to the webview. A malformed `hello` is ignored.
- **Compatibility doc (US-014).** `documentation/compatibility.md` explains the handshake and the warning; the
  existing matrix stays as a frozen table for versions before the handshake, with no new rows.
- **`off.console.*` (US-015).** New commands `off.console.log` / `off.console.error` (no data). The host clears the
  matching redirection; JS `unsubscribe()` and Python's unsubscribe send them. An old extension renders nothing for
  them (same as `hello`), so the script works, only the redirection stays on as before.
- **Callback guard (US-015).** While a console callback runs, output that the callback writes synchronously goes to
  the panel as a normal log line instead of back into the callback (JS: `console.log`/`console.error` routed to
  `ui.log`/`ui.error` for the callback's duration; Python: the equivalent for `print`). Output written after an
  `await` inside an async callback is not covered; documented.
- **Old-version check.** Every protocol task runs scripts written for the published libraries (npm and PyPI 1.0.7,
  installed into a gitignored scratch folder; the PowerShell file from commit `3a35ce8`) against the new extension.
- **Delegation.** Plans by Codex (policy model: Terra), implementation by Codex on Luna. Codex's sandbox cannot spawn
  processes or run Vite, so the builds, repros and test-instance checks were run by Claude (`DEV_INSTANCE=epic3`, CDP
  9393, inspector 9394); review fixes made by Claude are listed in each task's "Verification" section.

## Tasks

| ID | Title | Status |
|---|---|---|
| [US-012](../tasks/US-012-js-module-and-lifetime/README.md) | JS library: native ESM default import, script lifetime, `completeWhenPromise` | done |
| [US-013](../tasks/US-013-library-parity/README.md) | Library parity; table-driven PowerShell | done |
| [US-014](../tasks/US-014-protocol-handshake/README.md) | Protocol version handshake (`hello`) and compatibility doc | done |
| [US-015](../tasks/US-015-console-unsubscribe/README.md) | Console redirection: `off.console.*` and the callback guard | done |

## Found, not in scope

- **stderr ordering in console redirection.** Subscribe/unsubscribe commands travel on stdout and stderr is a separate
  pipe, so a stderr write right after `on`/`off` can overtake the command. Documented in `documentation/api.md`; the
  fixtures and console demos wait briefly before such writes. Backlog item.
- **Unknown commands in the webview.** An old webview stores a newer library's `hello` / `off.console.*` as an empty
  output item (renders nothing). Roadmap phase 8: ignore unknown commands.
- **Repro tooling.** `tools/repro/e2e.js` exits 0 on `TIMEOUT` and passes no script arguments; the test-instance
  helpers used in this epic (run a file through the extension host, answer dialogs, read the panel) were scratch
  scripts. Roadmap phase 4.
- **Wire regressions caught only by comparison.** The table-driven PowerShell file first serialized every array as
  `{"value":[...],"Count":n}` on Windows PowerShell 5.1 and parsed every dialog answer as a date; neither showed in the
  demos' visible output. `tools/repro/ps-parity/ps-parity.mjs` now guards the PowerShell wire format.
- Not verified: PowerShell 7 (not installed), a new library against an old extension (no old VSIX installed; the old
  webview code path is described in US-014), the Python library installed as a distribution (only the source fallback
  `version: "unknown"` ran), concurrent first sends in Python.
