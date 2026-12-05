# EPIC-004: Tooling and CI (roadmap phase 4)

**Status:** completed 2026-12-05 · **Started:** 2026-12-05 · **Roadmap:** [Phase 4 — Tooling and CI](../roadmap.md#phase-4--tooling-and-ci)

## Goal

Make the build reproducible and checked on every push: the extension ships as one esbuild bundle packaged by
`@vscode/vsce` with no runtime dependency it does not need, a CI workflow builds, lints, type-checks and packages
everything on Windows and uploads the VSIX, and the repro and test-instance tooling becomes proper tools that fail
loudly instead of throwaway helpers.

## Scope

| Roadmap item | Source ([extension-and-libs.md](../reviews/extension-and-libs.md)) | Task |
|---|---|---|
| `tools/repro/e2e.js` exits 0 on `TIMEOUT`, passes no script arguments | EPIC-003 "Found, not in scope" | US-016 |
| Test-instance helpers (open and run a file, answer dialogs incl. the contenteditable text input, read the panel) as `tools/dev-instance/` commands | EPIC-003 "Found, not in scope" | US-016 |
| `vsce` → `@vscode/vsce`; drop the empty `activationEvents` | §2 F, §3; EPIC-001 "Found, not in scope" | US-017 |
| Bundle the extension with esbuild (one `out/extension.js`, nothing from `node_modules` shipped) | §2 F | US-017 |
| Drop `uuid` for `crypto.randomUUID()` (extension, `shared/ViewMessage.ts`, JS library) | §2 F | US-017 |
| CI builds the VSIX on every push and uploads it; `npm ci` everywhere; CI runs `node tools/protocol-check.mjs` | §2 G, §3 "Workflows" | US-018 |
| The 7 lint errors in `webview-ui/src/common/classes/view.tsx` | EPIC-001 "Found, not in scope" | US-018 |

Out of scope: every webview migration step (the webview keeps its own `uuid` until phase 5 removes it, R3/R4),
agent access (phase 9), releasing. No version is bumped in this epic.

## Task breakdown

US-016 comes first, so the packaging change in US-017 is verified with the new test-instance commands. US-018 runs
last, because CI calls the build commands and checks the other two tasks define.

1. **US-016 — Repro and test-instance tooling.** `e2e.js` exits non-zero on `TIMEOUT` and refuses extra arguments it
   cannot forward. `tools/dev-instance/index.mjs` gains commands that EPIC-003 did with scratch scripts: open a file,
   run it through the extension (normal and separate panel), read the Script UI panel as text, answer the open dialog
   (buttons, text input including the contenteditable one, checkboxes/radios where present), stop the script, and
   evaluate in the extension host. `tools/repro/vs.mjs` and `exthost.mjs` fold into these commands. The commands
   must not depend on the extension's internal module layout, so they keep working after US-017 bundles it.
   Verify: the JS, Python and PowerShell demos driven end to end through the new commands in the test instance;
   `e2e.js` on a script that never ends exits non-zero.
2. **US-017 — Packaging: `@vscode/vsce`, esbuild bundle, no `uuid`.** `package.json` `main` points at the esbuild
   bundle `out/extension.js`; `npm run compile` type-checks and builds it; the VSIX contains the bundle, `media/` and
   the static files, and no `node_modules/`. `uuid` is replaced by `crypto.randomUUID()` in the extension,
   `shared/ViewMessage.ts` and the JS library. Verify: `npx @vscode/vsce ls` / `package` and the file list; the
   packaged VSIX installed into the test instance (not just the dev-host folder) runs the three demos; the JS library
   builds and `demo/index.ts` runs; the repros that load `out/` still run.
3. **US-018 — CI workflow.** One workflow on every push and pull request (and manual dispatch), on `windows-latest`:
   `npm ci` for the root, `webview-ui` and `interactive-script-js`; compile and bundle; webview build and lint;
   JS library build; Python package build; `node tools/protocol-check.mjs`; the headless repro checks; package the
   VSIX and upload it as an artifact. It never publishes. The release workflows switch to `npm ci`. Verify: every
   step run locally in order from a clean clone; workflow syntax checked (actionlint if obtainable, else a careful
   read); no workflow that publishes can run on a branch push.

## Decisions

- **Order.** US-016 → US-017 → US-018, implemented one at a time (they share docs and the repro scripts). Plans for
  US-016 and US-017 were written in parallel; US-018 was planned while US-016 was being fixed, against the reviewed
  US-017 plan (its build commands were settled there), to save time.
- **Script arguments in `e2e.js`.** The extension has no way to pass arguments to a script (`RunningProcess.run`
  takes only the file), so `e2e.js` cannot forward them faithfully. It rejects extra arguments with a usage error
  instead of silently dropping them; a repro that needs input reads environment variables, which `e2e.js` passes
  through. Timeout stays the optional second argument.
- **Test-instance commands reach VS Code from outside.** Opening and running a file goes through the workbench
  (command palette / quick open) or through the `vscode` API obtained in the extension host for this extension's
  main module, never through `require.cache` lookups of individual compiled modules, which the bundle removes.
- **No test-only API in the product.** The extension does not export state for the tools. Repro scripts that read
  internal modules from `require.cache` in the running extension host (`state.js`, `view-toggle.js`,
  `grid-open.js`, `window-grid-twice.js`) are ported to behavior-level checks with the new commands where the
  behavior is visible, or kept for the `e2e.js` harness that loads the tsc output; US-017 decides each one.
- **Bundle layout.** esbuild bundles `src/extension.ts` with `shared/` and `shared_internal/` into
  `out/extension.js` (CommonJS, `vscode` external, Node target matching VS Code 1.74's extension host). `tsc` keeps
  type-checking and still emits `out/src/…` for the `e2e.js` harness; that output is excluded from the VSIX. Source
  maps are written for development and excluded from the VSIX (as today). Production dependencies (`anser`) are
  bundled, so the VSIX ships no `node_modules/`.
- **`crypto.randomUUID()`.** `globalThis.crypto` is not available on every runtime involved (VS Code 1.74's extension
  host runs Node 16; JS-library users may run Node 16/18), so the id helper uses Node's `crypto.randomUUID` where the
  global is missing. The exact helper is chosen in US-017 so the webview, which compiles `shared/`, does not pull a
  Node module into its bundle.
- **`activationEvents`.** Removed with the move to `@vscode/vsce`, which accepts a manifest without it for
  `engines.vscode ^1.74`.
- **CI platform.** `windows-latest` only: most users run on Windows, the runner has Windows PowerShell 5.1, `pwsh`,
  Python and Node, and the process-launch code paths are Windows-specific. A Linux job is not added in this epic.
- **CI triggers.** The new workflow runs on `push` (all branches), `pull_request` and `workflow_dispatch`, and only
  builds, checks and uploads the VSIX artifact. Publishing stays in the tag-triggered `publish-js.yml` /
  `publish-python.yml` (and their manual dispatch). Whether `build-extension.yml` (tag `ext-v*` / manual, artifact
  only) merges into the new workflow is decided in US-018.
- **Webview lint in CI.** CI runs `npm run lint` in `webview-ui`, so US-018 fixes the 7 existing errors in
  `src/common/classes/view.tsx` with type-only edits (the file is still deleted in phase 8). Changing existing types
  is not new React code.
- **What CI runs from the repros.** Only checks that are headless and deterministic and that exit non-zero on
  failure (for example `protocol-check.mjs`, `js-lifetime.mjs`, `ps-parity/`). A repro that only prints output for a
  human to read stays out of CI. US-018 lists the set.
- **Ported extension-host repros (US-017).** `state.js` is retired (its E7/E8 checks are the `run`/`panel` flow after
  hide/show); `view-toggle.js`, `grid-open.js`, `grid-edit.js`, `grid-save.js` and `window-grid-twice.js` run through
  `exthost-eval`, which binds `vscode` to this extension's API found by package identity (works for the development
  host and an installed VSIX). The window-grid check runs a real fixture (`tools/repro/window-grid-twice-fixture.js`).
- **`build-extension.yml` deleted (US-018).** The CI workflow also runs on `ext-v*` tag pushes and uploads the same
  VSIX artifact, so the separate tag/manual build workflow was redundant.
- **CI on Node 24 (US-018).** It matches the only Node version the lead could verify on and runs `.ts` natively, which
  lets `js-lifetime.mjs` into CI. Publishers keep their Node 20 setup. Python 3.11 in CI (as the PyPI publisher);
  verified locally with 3.12.
- **`ps-parity.mjs` accepts the one documented difference (US-018).** A single checkbox item is sent as a one-element
  array now (an intended EPIC-003 change); the comparator reports it and fails on anything else, so it can gate CI.
- **The 7 `view.tsx` lint errors (EPIC-001).** Fixed in US-018 with type-only edits (`Symbol` → `symbol`, the empty
  interface → a type alias), because CI lints the webview. The file still goes away in phase 8.
- **Delegation.** Plans by Codex on the policy model, implementation by Codex on Luna in a fresh session. Codex's
  sandbox cannot spawn processes or run Vite, so the builds, repros and test-instance checks are run by Claude
  (`DEV_INSTANCE=epic4`, CDP 9403, inspector 9404).

## Tasks

| ID | Title | Status |
|---|---|---|
| [US-016](../tasks/US-016-repro-tooling/README.md) | Repro and test-instance tooling | done |
| [US-017](../tasks/US-017-bundle-and-vsce/README.md) | Packaging: `@vscode/vsce`, esbuild bundle, no `uuid` | done |
| [US-018](../tasks/US-018-ci-workflow/README.md) | CI workflow | done |

## Found, not in scope

- **Select-record in `answer --record`** is implemented but was not exercised: no demo entry point shows a
  select-record dialog. Check it the first time a task needs it.
- **Stale generated copies after dependency changes.** `tools/repro/.jslib` (gitignored, compiled by hand with
  `npx tsc -p interactive-script-js/tsconfig.json --outDir tools/repro/.jslib`) and `interactive-script-js/dist`
  kept requiring the removed `uuid` until rebuilt. Backlog item: let the `.jslib` repros build it themselves.
- **`@vscode/vsce` 2.32.0** is pinned (supports Node 16+); 3.x exists. Backlog item.
- **npm 11 allow-scripts.** `npm ci` skips the install scripts of `esbuild`, `@vscode/vsce-sign` and `keytar`. esbuild
  runs from its platform package; the other two are needed only for signing and Marketplace login. Nothing to change
  now; revisit if a publish step ever runs `vsce` from CI.
- **PowerShell in CI** runs on `pwsh` 7 if the runner's `PATH` puts it first (the launch prefers `pwsh`), while local
  verification used Windows PowerShell 5.1. `ps-parity.mjs` always uses `powershell.exe` 5.1. The first CI run shows
  which one `ci.mjs`'s PowerShell fixture used.
- **First real CI run.** Nothing was pushed; runner-specific details (npm cache, `cygpath` in the runner's Git Bash,
  `windows-latest` Node 24 / Python 3.11) are checked by the first push.
- **Webview lint warnings** (27, mostly unused `eslint-disable` directives) do not fail lint; most of the files go
  away in phases 5–8.
