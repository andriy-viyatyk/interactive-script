# EPIC-005: Agent and board access (roadmap phase 9)

**Status:** completed 2026-12-05 · **Started:** 2026-12-05 · **Roadmap:** [Phase 9 — Agent and board access](../roadmap.md#phase-9--agent-and-board-access-runs-after-phase-4)

## Goal

Let an AI agent, or a board in vscode-persephone-boards, drive the Script UI panel through one VS Code command,
`interactiveScript.call(path, args)`, backed by an [ai-vision](https://github.com/andriy-viyatyk/ai-vision) tree with the
same `call(path, args)` shape and `$help` conventions as Persephone's `persephone` and vscode-persephone-boards'
`persephone-vscode` trees. First nodes: `panel`, `scripts`, `grid` and a short agent guide.

**Done when** (roadmap): in the test instance, an agent pushes log lines, asks a confirm and gets the answer, opens a
grid, and runs and stops a demo script, all through `interactiveScript.call`.

## Scope

| Roadmap item | Task |
|---|---|
| First CI run of `c38ede2` (EPIC-004 "Found, not in scope") | checked, green: no task (see Decisions) |
| `interactiveScript.call` command, ai-vision tree root, safety rules, result format, agent-access setting | US-019 |
| `panel` node: show/focus, `push(entries)`, `clear()`, `read()`, `state`, dialog answers | US-019 |
| Test setup: the test instance loads a second extension and opens an untrusted workspace (Restricted Mode) | US-019 |
| `scripts` node: `run(file, { separate })`, `stop()`, the running scripts | US-020 |
| `grid` node: open a JSON / CSV file in the grid editor, show data in a grid window | US-020 |
| The agent guide served by the tree (`guides`) | US-019 (skeleton), US-020 (complete) |
| From vscode-persephone-boards: `commands.execute("interactiveScript.call", …)` works; the dedicated mount and the board permission work are recorded as cross-repo follow-ups | US-020 (verification), roadmap |
| User docs: `documentation/agent-access.md`, README | epic close |

Out of scope: any change in `C:\projects\vscode-persephone-boards`; webview phases 5–8; protocol changes for scripts
(the libraries do not change: the tree reuses the existing command format); releasing and version bumps.

## Task breakdown

1. **US-019 — `interactiveScript.call` command and the `panel` node.** Adds the `ai-vision` dependency (bundled by
   esbuild; it is ESM-only), the command, the call adapter (input parsing, trust check, agent-access setting, result
   format), the tree root with its overview, a `guides` node, and the `panel` node backed by a host-side mirror of the
   bottom panel's entries. Adds `--extension <dir>` (repeatable) and `--restricted` to `tools/dev-instance start`.
   Verify in the test instance: `$help` walk; push log lines; push a confirm, answer it with `answer --button`, read the
   answer through `panel.dialogResult`; `read()` / `state` / `clear()`; refusal in Restricted Mode; setting off.
2. **US-020 — `scripts` and `grid` nodes, guide.** `scripts.run(file, { separate })` (workspace files only), `stop()`,
   `list`; `grid.open(file)` and `grid.show(data, options)`; the guide pages completed. Verify: run and stop a demo
   through the tree; a path outside the workspace refused; open a `.csv`/`.json` in the grid editor and show data in a
   grid window; load vscode-persephone-boards' built output as the second extension and call through its
   `commands.execute`.

US-020 builds on US-019's adapter and path helper, so they run one after the other.

## Decisions

- **CI.** The first real CI run (run 47542665626, push of `c38ede2`) passed in 1m50s and uploaded the VSIX artifact.
  No fix task. Its annotations: GitHub forces `actions/checkout@v4`, `setup-node@v4`, `setup-python@v5` and
  `upload-artifact@v4` from Node 20 onto Node 24 (deprecation warning, backlog: move to the Node 24 majors), and the
  known webview lint warnings. The workflow's own `run:` steps use `pwsh` 7 (the runner default shell).
- **Agent-access switch (roadmap open decision 5): a setting, default on.** `interactiveScript.agentAccess`
  (boolean, default `true`, `scope: "application"`). Any extension can execute a VS Code command, so the user needs a
  way to turn the surface off without uninstalling; default on, because the surface reaches only what the user could
  do from the panel anyway (below) and agents and boards should work without setup. Application scope, so a
  workspace's `.vscode/settings.json` cannot change it (a workspace can only ever turn it off by being untrusted).
  When off, every call, including `$help`, answers `{ error, code: "disabled" }` naming the setting.
- **Safety rules.**
  - *Restricted Mode.* The extension declares no `capabilities.untrustedWorkspaces`, so VS Code does not activate an
    installed copy in Restricted Mode and `interactiveScript.call` does not exist there (the caller gets "command not
    found"). The adapter also checks `vscode.workspace.isTrusted` itself and refuses every method call and assignment
    when it is false (`code: "restricted"`; reads and `$help` still answer). That check is not only a fallback: an
    extension loaded with `--extensionDevelopmentPath` stays active in Restricted Mode (seen in US-019), and the adapter
    refused there. Calls are classified as acting when they carry `args` or `value` or when the parsed path contains an
    inline call segment (`panel.show()`), so inline syntax cannot bypass the check. The refusal text follows
    vscode-persephone-boards' `restrictedModeRefusal`.
  - *Workspace files only.* Every path argument (`scripts.run`, `grid.open`) resolves against the workspace folders
    (relative paths resolve against the first folder; absolute paths must lie inside a folder after `realpath` on both
    sides, so a symlink or `..` cannot escape). Files outside are refused with `code: "outside-workspace"`.
  - *No arbitrary execution.* `scripts.run` runs only `.js`, `.ts`, `.py` and `.ps1` files inside the workspace, the
    same files and the same launch as the Run button; there is no node that runs a command line, evaluates code or
    passes script arguments. `panel.push` accepts only display and dialog commands (`log.*`, `output*`, `input.*`,
    `inline.*`); host commands that touch files or windows (`file.*`, `window.*`, `on/off.console.*`) are refused.
    `grid.show` opens data in an untitled grid document (the existing `window.grid` path); nothing is written to disk
    until the user saves it.
  - *Dialogs need the user's click.* The tree has no way to answer a dialog. `panel.push` with `input.*` /
    `inline.*` entries shows them and returns their ids; the agent reads the answer later.
  - *Getters do no work.* As in vscode-persephone-boards: property getters and `children()` never have side effects;
    only methods and assignments act. The adapter classifies a call as non-read when it carries `args` or `value`.
- **Activation: `onStartupFinished` (US-019).** The command is contributed (hidden from the Command Palette) so it
  gets implicit `onCommand` activation, but before activation `vscode.commands.getCommands()` does not list it, and
  vscode-persephone-boards' `commands.execute` checks that list first and answers "Unknown command". So the extension
  activates on `onStartupFinished`; its `activate` only registers providers and commands, so the cost is small.
- **A dialog brings the panel into view (US-019).** `panel.push` with a dialog focuses a hidden Script UI panel, since
  the dialog waits for the user's click; display-only pushes do not steal focus once the panel exists.
- **Command shape.** `interactiveScript.call(path?, args?)` with `path` a string and `args` an array (method call), or
  `interactiveScript.call({ path, args?, value?, maxLength? })` (the MCP input shape; the only way to assign).
  `executeCommand("interactiveScript.call")` with no arguments returns the overview. This is what
  vscode-persephone-boards' `commands.execute("interactiveScript.call", "panel.push", [[…]])` produces (it spreads
  its arguments after the id).
- **Result format.** The command resolves (never rejects for a call error) with a plain JSON object:
  `{ path, result?, error?, code?, hint?, truncated?, totalLength?, shown?, total?, resolvedUpTo? }` — ai-vision's
  `ICallResult` with `hint` flattened to its text. `error` and `code` are set for refusals (`disabled`, `restricted`,
  `outside-workspace`, invalid input) and member errors. A program checks `error`; an agent reads `result` and `hint`.
  Results are shaped with ai-vision's `maxLength` (default 20,000, capped at 100,000). One `seenKinds` set per caller
  is not tracked (a command has no session), so every hint lists members in full.
- **Panel entries are the scripts' command format.** `panel.push(entries)` takes an array of
  `{ command, data?, commandId? }` objects, the same JSON a script writes after its command marker
  (`documentation/api.md`); a plain string is a `log.log` line. A `commandId` that is already in the panel updates
  that entry in place (progress bars), as for scripts. Unknown or refused commands fail the whole call before anything
  is shown. Result `{ entryIds, dialogIds }`, returned at once (dialogs are non-blocking, as in Persephone's
  `logView.push`).
- **Dialog answers.** `panel.dialogResult(id, waitSeconds = 0)` returns `{ answered: true, result }` (the entry's
  `data` with the user's answer), or `{ answered: false }` after waiting at most `waitSeconds` (capped at 25 s, under
  vscode-persephone-boards' 30 s `commands.execute` timeout). Answers of agent-pushed dialogs are consumed by the host
  and never forwarded to a running script's stdin.
- **Panel state lives in a host-side mirror.** The webview keeps its items in React state, and phase 8 replaces that
  code, so the host records what it posts to the bottom panel (keyed by `commandId`, replace on update, reset on
  `clear` and when the view is recreated) and the replies it receives. `read()` and `state` answer from the mirror; the
  protocol, not the React code, is the contract. The mirror holds at most the last 2,000 entries.
- **Agent-started scripts in the panel.** `scripts.run` uses the same panel and launch as the Run button; before the
  script's output the panel shows one `log.info` line, `Started by an agent: <workspace-relative path>`, so the user
  sees who started it. The script runs as saved on disk: an open editor with unsaved changes is not saved (that would
  change the user's file without asking); the result then carries `unsavedChanges: true`. A busy bottom panel answers
  `code: "busy"` instead of the user-facing error notification.
- **Guide.** A `guides` node (`guides["overview"]`, …) as in vscode-persephone-boards, text compiled into the bundle;
  the user-facing page is `documentation/agent-access.md`.
- **Test setup.** `tools/dev-instance start` gains `--extension <dir>` (repeatable; another
  `--extensionDevelopmentPath`) and `--restricted` (trust on, a fresh untrusted copy of a small fixture workspace in
  the OS temp folder). vscode-persephone-boards is loaded from its existing built `dist/` (no build, no change in that
  repo).
- **Delegation.** Plans by Codex on the policy model, implementation by Codex on Luna in a fresh session; Claude
  reviews the plans and runs the builds, CI steps and the test instance (`DEV_INSTANCE=epic5`, CDP 9413, inspector
  9414), because Codex's sandbox cannot spawn processes.

## Tasks

| ID | Title | Status |
|---|---|---|
| [US-019](../tasks/US-019-agent-call-panel/README.md) | `interactiveScript.call` command and the `panel` node | done |
| [US-020](../tasks/US-020-agent-scripts-grid/README.md) | `scripts` and `grid` nodes, guide | done |

## Cross-repo follow-ups (vscode-persephone-boards)

- **Dedicated mount.** Mount the Script UI tree as a node of the `persephone-vscode` tree (for example
  `scriptUi.*`, forwarding to `interactiveScript.call`), so agents find it from the overview instead of through
  `commands.execute`.
- **Boards.** A board with the `appScripting` grant already reaches the command through
  `persephone.call("commands.execute", { args: ["interactiveScript.call", path, args] })`. Its board call filter
  protects only `persephoneBoards.*` and `security.workspace.trust.*` settings; it should also protect
  `interactiveScript.agentAccess`, so a board cannot turn agent access back on after the user turned it off.

## Found, not in scope

- **`window.grid` ignores `columns`.** `WindowGridData.columns` is part of the protocol (`shared/commands/window.ts`),
  but `handleWindowGridCommand` writes only `data` into the untitled grid document and `GridView` passes
  `gridColumns: undefined`, so a script's column titles, widths and types are dropped. `grid.show` therefore takes only
  a title. Backlog item.
- **Demo components with extensionless imports fail under native Node type stripping.** Without ts-node in `demo/`,
  `demo/components/ui.show.textBlock.ts` stops with `ERR_MODULE_NOT_FOUND` for `./constants` (same from the Run button;
  `documentation/settings.md` notes native stripping may need explicit extensions). Backlog item.
- **The development host stays active in Restricted Mode.** Only an installed copy is disabled there; the adapter's
  trust check covers the development host (EPIC-005 decision). Nothing to change.
- **Not exercised:** the 2,000-entry mirror eviction, view recreation during a `dialogResult` wait, closing a
  separate panel during launch and concurrent run/stop (code read only).
