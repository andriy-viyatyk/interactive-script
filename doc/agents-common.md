# Interactive Script — Project Guidelines

> **Shared instructions for all coding agents.** Claude Code imports this via `@doc/agents-common.md` in
> [CLAUDE.md](../CLAUDE.md); Codex is directed here by [AGENTS.md](../AGENTS.md).

## Quick start

1. Read this file completely.
2. Active work: [active-work.md](active-work.md). Planned direction: [roadmap.md](roadmap.md).
3. Background for any change: the review reports in [reviews/](reviews/).

## Project overview

A VS Code extension (Marketplace: `andriy-viyatyk.interactive-script`) that gives scripts an interactive UI. A JS/TS,
Python or PowerShell script runs as a child process; it writes JSON commands to stdout, the extension forwards them to
a webview (the **Script UI** panel), and the user's answers go back on stdin. The same webview also hosts a grid
editor for `*.grid.json` / `*.grid.csv`.

Four shipped artifacts, versioned separately:

| Artifact | Folder | Published to |
|---|---|---|
| VS Code extension | root (`src/`, `shared/`, `shared_internal/`, `media/` built from `webview-ui/`) | VS Code Marketplace |
| JS/TS library `interactive-script-js` | `interactive-script-js/` | npm |
| Python library `interactive-script-py` | `interactive-script-py/` | PyPI |
| PowerShell library | `powershell_demo/interactive-script-ps.ps1` | copied by users |

User documentation: `README.md` (Marketplace page) and `documentation/*.md`.

## Folder structure

```
src/                 extension host: code-runner/ (processLaunch.ts: how each language starts; RunningProcess.ts:
                     protocol), web-view/ (views, CSP), utils/ (hostCommands.ts: commands both webview and script send),
                     agent/ (the interactiveScript.call command: ai-vision tree with panel, scripts, grid, guides;
                     callAdapter.ts owns input, trust and the agentAccess setting; panelMirror.ts records the panel)
shared/              protocol: command types used by the host, the webview and the JS library
shared_internal/     host ↔ webview messages for the grid editor
webview-ui/          the framework-free TypeScript webview, builds into ../media. src/main.ts reads appInput,
                     receives the grid document and dispatches to src/views/grid-editor/ or src/views/output/.
                     src/ui/ is the vanilla kit (View, h, icons, controls on av-grid; a dev-only gallery at `npm start` +
                     ?gallery=1&theme=dark|light|high-contrast). src/theme.css maps VS Code theme variables to
                     av-grid's --p-* tokens (the only place with fallback color values). src/grid-data.ts is the
                     parse/serialize pipeline (CSV via av-grid, packed JSON validation), and re-exports helpers from
                     src/grid-columns.ts. That av-grid-free module holds column inference and Script UI row helpers.
                     src/views/output/ is the Script UI: OutputModel (entries + id index + per-entry UI state),
                     OutputListView (av-grid MeasuredRowGrid, follows new output), entry-factories.ts (command →
                     entry view; unknown commands are ignored), EntryHost (per-entry error fallback), DialogFrame /
                     EntryFrame. Entries expose the data-* contract that tools/dev-instance reads (its README).
interactive-script-js/, interactive-script-py/, powershell_demo/   client libraries
demo/, python_demo/, powershell_demo/   demo scripts, one per command
documentation/       user documentation
doc/                 developer documentation, task tracking, reviews
tools/dev-instance/  isolated VS Code test instance (see "Verifying changes")
tools/repro/, tools/repro-webview/   repro scripts from the 2026-12 review
```

## Commands

```bash
npm run compile                    # tsc emit to out/src, out/shared and out/shared_internal, plus out/extension.js
                                       # bundle (vscode external; Node 16 target)
npm run compile:production         # tsc emit plus minified production bundle for packaging
npm start                          # watch tsc output
npm run watch:bundle               # rebuild the bundle as source changes (use with npm start)
cd webview-ui && npm run build     # webview → media/ (tsc -b + vite build)
cd webview-ui && npm run lint      # eslint for the webview
node tools/repro-webview/06-bundle-sizes.mjs   # per-view load size of the built webview (after the build)
node tools/repro-webview/run.mjs 07-grid-data.ts   # headless grid-data round trip over the fixtures (also 02, 04)
DEV_INSTANCE=... node tools/repro-webview/08-grid-timing.mjs <absolute copy of a big *.grid.json|csv>  # 100k timing in the test instance
npm run build                      # package the VSIX (@vscode/vsce, without dependency discovery)
npx vsce ls --no-dependencies     # inspect the files selected for the VSIX
```

## Verifying changes

The project has no automated test suite. Do not add test frameworks or unit tests unless the user asks. Verify each
change by running it:

- **Isolated VS Code test instance** (`tools/dev-instance/`, Node ≥ 22). It has its own user-data and extensions
  folders under `.vscode-test/` and loads this repo as an Extension Development Host; it never touches the user's own
  VS Code. Build first (`npm run compile`, and `npm run build` in `webview-ui` for webview changes).

  ```bash
  node tools/dev-instance/index.mjs start            # [--workspace <dir> | --restricted] [--extension <dir> ...] [--fresh]
  node tools/dev-instance/index.mjs start --fresh --vsix <path>  # run the installed VSIX in the isolated profile
  node tools/dev-instance/index.mjs screenshot out.png
  node tools/dev-instance/index.mjs eval '<js>'      # in the workbench page
  node tools/dev-instance/index.mjs eval --list      # CDP targets; webviews are iframe targets
  node tools/dev-instance/index.mjs eval --target vscode-webview '<js>'
  node tools/dev-instance/index.mjs eval --target vscode-webview --cdp Input.insertText --params '{"text":"Ada"}'
  node tools/dev-instance/index.mjs logs | restart [--build] | restart --hard [--build] | status | stop
  node tools/dev-instance/index.mjs open <file>
  node tools/dev-instance/index.mjs run <file> [--separate]
  node tools/dev-instance/index.mjs panel [--separate <file>] [--tail <N>] [--json]
  node tools/dev-instance/index.mjs answer --button <label> [--text <text> | --check <label>=<on|off>... | --radio <label> | --date <YYYY-MM-DD> | --select <label> | --record <cell-text>] [--separate <file>]
  node tools/dev-instance/index.mjs script-stop [--separate <file>]
  node tools/dev-instance/index.mjs exthost-eval '<js>' [--json]
  ```
  Commands that act wait for their observable effect; `--timeout <seconds>` bounds the wait (default 20). Exit codes
  are 0 success, 1 failure or timeout, 2 usage. `panel` scrolls the virtualized list to read rendered rows (one row per
  output item, which can span several lines); `--tail N` reads the last N rows. Select a separate panel with its
  script file path. Quote labels and text for your shell.

  `answer` waits for the dialog to appear, so a demo can be driven as `run`, then one `answer` per dialog. The
  instance passes its environment to scripts: start it with `PYTHONPATH=<repo>/interactive-script-py` to run the
  Python demos against the local library; the JS demos import the built local library linked into `demo/node_modules`
  (`npm install --no-save ../interactive-script-js` in `demo/`).

  `exthost-eval` executes code in the extension host with `vscode` bound to this extension's API (found by package
  identity, so it works for the development host and an installed VSIX; `undefined` until the extension is active).
  The repros `tools/repro/grid-*.js`, `view-toggle.js` and `window-grid-twice.js` are evaluated this way.
  `tools/repro/e2e.js` accepts only a script and optional timeout; use environment variables for fixture input.

  Default ports 9343 (CDP) / 9344 (extension-host inspector). Installed-VSIX mode installs the absolute package path
  into the isolated extensions directory with the matching VS Code CLI and omits `--extensionDevelopmentPath`.
  Stop a running instance before requesting `--vsix`; `restart --hard` retains the installed mode and VSIX path.
  `--build` recompiles source but does not rebuild or reinstall an existing VSIX. Paths with spaces are supported.
  `start --restricted` copies the dedicated fixture into a unique OS temp folder with workspace trust enabled; it
  cannot be combined with `--workspace`. Repeat `--extension <dir>` to load additional development extensions; this
  cannot be combined with `--no-extension` or `--vsix`, and hard restart preserves these paths and creates a fresh
  restricted workspace.
  Parallel agents use their own instance:
  `DEV_INSTANCE=<name> DEV_CDP_PORT=<port> DEV_INSPECT_PORT=<port>`. Always `stop` the instance when done.
- **Repro scripts** in `tools/repro/` and `tools/repro-webview/` (see the review reports for how each is run). A fix
  for a reviewed bug is done when its repro passes.
- **Old libraries**: a protocol change must keep the published libraries working; `tools/repro/compat/README.md`
  installs npm/PyPI 1.0.7 and the PowerShell 1.0.1 file and runs scripts written for them.
  `tools/repro/ps-parity/ps-parity.mjs` compares the PowerShell library's commands with the pre-EPIC-003 file.
- **Demos**: the scripts in `demo/`, `python_demo/` and `powershell_demo/` exercise every command.

## Task workflow (IMPORTANT)

### Finding work

On "let's work on tasks": read [active-work.md](active-work.md). If it is empty, propose the next item from
[roadmap.md](roadmap.md) and ask. Before starting, ask: "The next task is '[Task Title]'. Proceed, or pick a different
one?" and wait for confirmation.

### Auto-task creation

Work given without a defined task:

- **Small** (single fix): no task document; add an entry to **Active** in [active-work.md](active-work.md) with a
  generated `US-XXX` ID (next free number; see [tasks/completed.md](tasks/completed.md)).
- **Large** (multiple files): create `doc/tasks/US-XXX-short-name/README.md` and a linked **Active** entry.
- Relates to an epic → list it under that epic.
- Before committing, make sure a dashboard entry exists.

### Dashboard rules (STRICT)

Keep [active-work.md](active-work.md) current at every stage:

- **Task document created:** add a linked entry `- [ ] [US-XXX: Title](tasks/US-XXX-short-name/README.md)` under
  **Active** (starting now) or **Planned** (queued).
- **Work starts on a Planned task:** move it to Active.
- **Task completed:** mark `[x]` and follow the completion rules (standalone → [tasks/completed.md](tasks/completed.md);
  epic task → stays until the epic completes).

### Epics

A roadmap phase becomes an epic when it is picked up: `doc/epics/EPIC-XXX.md` with goal, scope (roadmap IDs such as
E1 or B3), task table, and decisions. The dashboard lists the epic with its tasks as sub-items.

### Creating a new task ("Let's create a task for ...")

Write a thorough task document **before** any implementation:

1. Create `doc/tasks/US-XXX-short-name/README.md`.
2. Investigate: read all relevant source (host, protocol, webview, the libraries affected) and the review report entry
   for the bug or refactoring.
3. Sections: **Goal**, **Background** (existing code and patterns), **Implementation plan** (step-by-step checklist
   with file paths), **Concerns / Open questions**, **Acceptance criteria** (including the repro or test-instance
   check), **Files changed**.
4. Add the dashboard entry (linked), and link the epic if any.
5. Present the document to the user and highlight concerns.
6. **Wait for review — do NOT implement** until the user says "let's implement".

### During implementation

- Update the task's progress checklist.
- Ask when uncertain.
- Do NOT commit automatically — wait for the user to ask.

### Commit messages — co-author attribution

Every commit attributes every agent that produced part of the work. Trailers, exact casing:

- Claude → `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- Codex → `Co-authored-by: Codex <noreply@openai.com>`

### Completing a task (user-initiated)

Do NOT run completion steps automatically; the user tests first. On "let's complete the task":

1. Verify the acceptance criteria (repro scripts, test instance, demos).
2. Update user documentation when behavior changed: `README.md`, `documentation/*.md`, the library READMEs.
3. Update developer documentation in `doc/` when structure or rules changed.
4. Dashboard: mark `[x]`, move standalone tasks to [tasks/completed.md](tasks/completed.md) with a short note (what
   changed, how it was verified, what was left open).
5. Task folder cleanup: ask the user before deleting.

Completing an epic: the same for all its tasks, then move the epic block to [epics/completed.md](epics/completed.md).

## Releases

The extension, the npm library and the PyPI library have separate versions. The extension version is in
`package.json`; `-dev` marks an unreleased version. Extension tags (`ext-v*`) run CI and produce a VSIX artifact;
`publish-js.yml` publishes the JS library on `js-v*` tags, and `publish-python.yml` publishes the Python library on
`py-v*` tags or manual dispatch. The user releases once at the end of the roadmap; do not create intermediate
releases. Releasing and publishing is always the user's decision.

## CI

`.github/workflows/ci.yml` runs on every push, pull request and manual dispatch using `windows-latest`. It installs
the root, webview and JS dependencies with `npm ci`, compiles the extension, builds and lints the webview, builds the
JS and Python packages, runs the protocol and headless repro checks, and uploads the VSIX as an artifact. CI never
publishes. Publishing is restricted to the package-tag and Python manual-dispatch triggers described above.

## Coding standards

- **TypeScript, `strict`** in the host and the webview. Descriptive names, direct imports (no barrels).
- **Protocol changes touch every side:** a command added or changed in `shared/commands/` needs the host, the webview,
  the JS, Python and PowerShell libraries, `documentation/api.md` and a demo. Keep field names identical across
  libraries.
- **Backward compatibility:** published libraries talk to whatever extension version the user has. Do not rename or
  remove a command or field without a compatibility path. Each library sends a one-way `hello` with its protocol
  version before its first command; when libraries start sending something an older extension does not understand,
  raise `PROTOCOL_VERSION` in `shared/protocol.ts` and the matching constants in the Python and PowerShell libraries
  (`node tools/protocol-check.mjs` compares them), and the extension warns about a library newer than itself. A new
  command must stay harmless on an old extension, which forwards unknown commands to the webview.
- **Windows first:** most users run on Windows. Paths with spaces and non-ASCII text are normal input; never build a
  shell command line from a file name.
- **Webview direction:** the webview uses no UI frameworks: framework-free TypeScript on the `ui/` kit and av-grid,
  with static CSS and VS Code theme variables.
- **No hardcoded colors** in the webview: use the `--p-*` tokens from `webview-ui/src/theme.css` (or `--vscode-*`).
  New webview code imports `av-grid` by named exports only (it tree-shakes; the whole grid is about 66 KB gzipped).
