# US-007: Packaging and release workflows

## Goal

Make the extension package contain its runtime files, activate on supported VS Code versions, and build independently of the npm and PyPI releases. Document the runtimes users currently need. This is [EPIC-001](../../epics/EPIC-001.md), roadmap phase 1 “Packaging and release”, and [extension and libraries review §3](../../reviews/extension-and-libs.md#3-packaging--marketplace-issues); review issue E9 supplies the PowerShell prerequisite repro.

## Background

The manifest claims VS Code 1.70 and explicitly activates only `showGrid`. Its six commands, `interactiveScript.bottomPanel` view and `interactiveScript.gridEditor` custom editor are all contributed and registered by `src/extension.ts` through `activateCodeRunner.ts`, `activateView.ts` and `otherCommands.ts`. VS Code 1.74 infers their activation events. The current `@types/vscode` range `^1.70.0` can resolve newer APIs than the minimum engine.

`.vscodeignore` ends with the single invalid exclusion `*.map.vscode-test`; `shared_internal/` is missing. The installed `vsce@2.15.0` `npx vsce ls` attempted its prepublish compile but failed with `spawn EPERM` in this planning environment. Inspection using the same installed vsce `listFiles` API with dependency detection disabled found 132 paths, including 54 maps and `shared_internal/grid-editor-commands.ts`; this diagnostic is not a substitute for the full `vsce ls`. `out/`, `media/`, icons and production dependencies are needed at runtime. The webview is built separately before packaging.

Both existing workflows match `v*.*.*`; the JS workflow builds a VSIX and discards it, then publishes npm. The Python workflow has OIDC permission and a password. JS library compilation needs root dependencies and `shared/` via its `tsconfig.json`. Python path selection uses the Microsoft Python extension when available and falls back to `interactiveScript.manualPythonPath` (default `python`). `RunningProcess.ts` invokes `node`, `ts-node`, `pwsh`, or the selected Python executable; it currently uses a shell. No protocol changes are needed: existing JS, Python and copied PowerShell libraries must remain interoperable with extension versions as before.

## Implementation plan

- [x] **`package.json` and `package-lock.json`:** set the VS Code engine to `^1.74.0`, remove the complete `activationEvents` array, and pin `@types/vscode` to `1.74.0`. Keep `version: "1.0.10-dev"`, all contributions, and the installed `vsce` dependency. The environment instruction assigns lockfile regeneration to the epic lead; `package-lock.json` remains untouched in this implementation.

- [x] **`.vscodeignore`:** preserve the existing exclusions and replace the malformed tail (and the existing bare `tools`, `doc`, `.claude` entries) as follows:

  ```text
  # before
  *.map.vscode-test
  tools
  doc
  CLAUDE.md
  AGENTS.md
  .claude

  # after (omit these comments from the file)
  **/*.map
  .vscode-test/**
  shared_internal/**
  tools/**
  doc/**
  CLAUDE.md
  AGENTS.md
  .claude/**
  ```

  Check the full listing for other repository-only artifacts, including `.agents/`, `.codex/`, generated VSIX files, test output and local configuration, and explicitly exclude any that appear. Do not exclude `out/shared_internal/**`: compiled code is required. Retain `out/`, `media/`, `icons/`, `icon.png`, manifest, README, license and production dependencies. `documentation/` is already excluded; VSIX README links must still work through vsce's repository link rewriting. Do not exclude dependency files wholesale to remove maps.

- [x] **`.github/workflows/publish-js.yml`:** replace the combined `Build and Publish` flow (`v*.*.*` → `js-v*`) with one npm-only job. Checkout with `actions/checkout@v4`; set up Node 20 using `actions/setup-node@v4` with `registry-url: https://registry.npmjs.org/`; run root `npm install`, then `npm install` and `npm run build` in `interactive-script-js`, then `npm publish --access public` in that directory with `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}`. Root install supplies TypeScript and shared dependencies. No extension build or PyPI step. Do not add manual dispatch to a publishing workflow: a tag is the deliberate release action.

- [x] **`.github/workflows/build-extension.yml` (new):** extract the extension half from `publish-js.yml`. Use this complete workflow shape:

  ```yaml
  name: Build extension
  on:
    push:
      tags: ['ext-v*']
    workflow_dispatch:
  jobs:
    build:
      runs-on: ubuntu-latest
      steps:
        - uses: actions/checkout@v4
        - uses: actions/setup-node@v4
          with:
            node-version: 20
        - run: npm install
        - run: npm install
          working-directory: webview-ui
        - run: npm run build
          working-directory: webview-ui
        - run: npm run compile
        - run: npx vsce package --out interactive-script.vsix
        - uses: actions/upload-artifact@v4
          with:
            name: interactive-script-vsix
            path: interactive-script.vsix
            if-no-files-found: error
  ```

  No Marketplace action or token. Manual dispatch builds an artifact only. Keep phase 4's `npm ci` migration and vsce replacement out of this task.

- [x] **`.github/workflows/publish-python.yml`:** change `tags: ['v*.*.*']` → `tags: ['py-v*']`; retain `workflow_dispatch`, checkout, Python 3.11, build and `packages_dir: interactive-script-py/dist/`. Keep job permissions `id-token: write` and `contents: read`. Remove `password: ${{ secrets.PYPI_TOKEN }}` and stale instructional comments. The publish step becomes:

  ```yaml
  - name: Publish to PyPI
    uses: pypa/gh-action-pypi-publish@release/v1
    with:
      packages_dir: interactive-script-py/dist/
  ```

  Before the next actual Python release, the user must register repository owner `andriy-viyatyk`, repository `interactive-script`, workflow filename `publish-python.yml`, and no environment on PyPI as a trusted publisher. No GitHub environment is configured here. Manual dispatch publishes too; use it only for an intended release. Do not trigger publishing during implementation.

- [x] **`README.md`:** insert a “Prerequisites” section before “How to use”, linking `documentation/installation.md`. State VS Code 1.74+, Node.js on `PATH` for `.js`, Node.js plus globally installed `ts-node` on `PATH` for `.ts` (`npm install -g ts-node typescript`), PowerShell 7 `pwsh` on `PATH` for `.ps1`, and a Python interpreter for `.py`. The Microsoft Python extension is optional: it supplies the selected interpreter by default; otherwise configure `interactiveScript.pythonPathSource` / `interactiveScript.manualPythonPath`, whose fallback is `python`. Interactive scripts additionally need the appropriate JS/Python package or copied PowerShell module. Change the PowerShell demo sentence “No installation is required” → “The module is included; PowerShell 7 (`pwsh`) is required.”

- [x] **`documentation/installation.md`:** replace `Under Construction` with an installation guide, keeping navigation links. Explain installing the extension from VS Code Extensions, VS Code 1.74+, the per-language executable prerequisites above, how to select Python with `ms-python.python` or manual settings, and project-local `npm install interactive-script-js`, `python -m pip install interactive-script-py` using the selected interpreter, or copying and dot-sourcing `interactive-script-ps.ps1`. Include checks `node --version`, `ts-node --version`, `pwsh --version`, and `python --version` as applicable; restart VS Code after changing PATH. Link settings and compatibility. Describe the current behavior, not the planned phase 2 fallback.

- [x] **Documentation audit:** `documentation/compatibility.md` currently lists published pairings through 1.0.9 and makes no VS Code floor or tag claim; keep it unchanged rather than asserting an unreleased pairing. `documentation/settings.md` already describes Python fallback and argument settings. Search tracked documentation for old `v*.*.*` release tags and `1.70` claims, and update any live instructions found to `ext-v*` (VSIX artifact/manual Marketplace), `js-v*` (npm), `py-v*` (PyPI); historical review and roadmap alternatives remain historical. No additional live user documentation claims were found. No compatibility row was added.

## Concerns / Open questions

- **Activation:** all six registered public commands and both providers are contributed, so 1.74 inference covers them; exercise each activation route from a fresh host. No explicit activation event is necessary.
- **Prerequisite versus compatibility:** raising the VS Code floor changes extension installation eligibility, not the wire protocol. Do not change message formats, client libraries or their versions; do not claim untested pairings. Test with existing copies where available, including old PowerShell copies.
- **Paths:** avoid introducing process launch changes or shell-built paths. Check a workspace and script path containing spaces and non-ASCII characters; existing shell expansion of special characters is review E10, deferred to phase 2, not a promise fixed here.
- **Publish credentials and versions:** PyPI registration is an external release prerequisite, not an implementation action. npm retains its existing secret. Release tags do not bump or validate package versions; the user must prepare an appropriate unpublished version before tagging or dispatching. Extension remains `1.0.10-dev`; library versions belong to other tasks. Marketplace publication remains manual.
- **Verification environment:** actionlint is absent and root `node_modules` has neither `yaml` nor `js-yaml`; review YAML by hand unless an already-installed parser is found. `vsce ls` failed with `spawn EPERM` here; run it in an environment where child processes are permitted and report failure rather than treating the reduced diagnostic as a pass. No existing repro specifically tests packaging or release routing; use the commands and manual checks below.

## Acceptance criteria

From the repository root, after implementing and installing the pinned dependency:

1. `npm run compile` exits 0 without TypeScript errors. `node -p "require('./package.json').engines.vscode + ' ' + require('./package.json').devDependencies['@types/vscode'] + ' ' + require('./package.json').version"` prints `^1.74.0 1.74.0 1.0.10-dev`; `node -p "require('./node_modules/@types/vscode/package.json').version"` prints `1.74.0`.
2. Build webview assets with `npm run build --prefix webview-ui`, then run `npx vsce ls` using the local devDependency. It exits 0; inspect its complete output: zero `.map` files anywhere, no `doc/`, `tools/`, `.vscode-test/`, `shared_internal/*.ts`, agent instructions or other development files. It includes `out/src/extension.js`, compiled `out/shared_internal/`, `media/`, `icons/`, `package.json`, `README.md`, license and runtime `anser` and `uuid`. Do not use `--no-dependencies` for this acceptance check.
3. Review all three YAML files: `ext-v1.2.3` triggers only extension artifact build, `js-v1.2.3` only npm, `py-v1.2.3` only PyPI; `v1.2.3` triggers none. Dispatch behavior matches the plan. Extension job builds webview before VSIX and uploads a nonempty artifact; npm builds shared code before publishing; Python has OIDC and no password. Check syntax with Node only if an existing YAML parser is available; do not install one for this. No tags, dispatches or publishes are needed to verify routing statically.
4. In an isolated VS Code test instance, `node tools/dev-instance/index.mjs start --fresh` after the builds; start with Script UI unopened and invoke the contributed commands individually in fresh sessions, including `Interactive Script: Run Script` with `tools/repro/hello.js`, `Run Script Separate`, `Stop Script`, `Clear Console`, `Show Grid` and `Open Interactive Script Settings`. Open the Script UI view directly in a fresh host and separately open a `*.grid.json` fixture as the custom editor: providers appear without an activation error. Open the panel before running where the existing E8 lifecycle issue requires it; that issue is outside this task. Run a representative interactive demo with a dialog, and verify output and response. Use `node tools/dev-instance/index.mjs logs` to inspect errors; finish with `node tools/dev-instance/index.mjs stop`. Repeat on VS Code 1.74 if available; record the version actually used.
5. For review E9, with prerequisites installed, run `node tools/repro/e2e.js powershell_demo/components/text.ps1` and `NO_SHIM=1 node tools/repro/e2e.js powershell_demo/components/text.ps1` in a shell supporting that environment-variable syntax. Expect the text `Text output methods:`, the `ui.text()` / `ui.log()` messages and `script.stop`, with no `TIMEOUT` or launch error. The harness exits 0 even on timeout, so its exit status alone is not evidence of success. On Windows PowerShell use `$env:NO_SHIM='1'; node tools/repro/e2e.js powershell_demo/components/text.ps1; Remove-Item Env:NO_SHIM`. If `pwsh` is unavailable, the epic permits the existing Windows PowerShell 5.1 shim for the first command; record that the actual `pwsh` check was not performed. In the test instance also run representative JS/TS, Python and PowerShell demos with their stated prerequisites, including a path with spaces and non-ASCII text; output and interactive responses should work. Preserve existing known E10 limitations.

## Files changed

- `package.json`, `package-lock.json`; `.vscodeignore`.
- `.github/workflows/publish-js.yml`, `.github/workflows/build-extension.yml` (new), `.github/workflows/publish-python.yml`.
- `README.md`, `documentation/installation.md`; any live release/minimum-version instruction discovered by the audit.
- This task document tracks the plan and implementation checklist.

**No change:** `documentation/compatibility.md` and `documentation/settings.md` based on the current audit; `src/`, `shared/`, `shared_internal/`, `webview-ui/`, all three libraries and demos, their versions, protocol and API docs. `doc/active-work.md` and `doc/epics/EPIC-001.md` are maintained by the epic lead. No unit tests or test frameworks.

## Verification (epic lead, 2026-12-05)

- Deviation: the installed `vsce@2.15` refuses a manifest without `activationEvents`, so `package.json` keeps
  `"activationEvents": []` (empty; VS Code ≥ 1.74 infers the events). `npm install --save-dev --save-exact
  @types/vscode@1.74.0` updated `package-lock.json`; `npm run compile` passes against the 1.74 typings.
- `npx vsce ls`: exit 0, 282 files, 0 `.map`, nothing from `doc/`, `tools/`, `.vscode-test/`, `.claude/`,
  `shared_internal/*.ts`, `CLAUDE.md`, `AGENTS.md`; includes `out/src/extension.js`, `out/shared_internal/`, `media/`,
  `icons/`, `icon.png`, `README.md`, `LICENSE.txt`, `anser`, `uuid`. Added `out/*.mjs` to `.vscodeignore`: the webview
  repro runner writes its bundles into `out/`, and a local package would otherwise ship them.
- Workflows reviewed: `build-extension.yml` (tag `ext-v*` or manual) builds the webview, compiles, packages and uploads
  the VSIX artifact; `publish-js.yml` publishes npm on `js-v*`; `publish-python.yml` publishes on `py-v*` (or manual)
  with OIDC and no password. A plain `v*` tag triggers nothing. Nothing was tagged or run.
- Fresh VS Code test instances: the extension is inactive at start and activates when a `*.grid.json` opens (custom
  editor), on "Interactive Script: Open Interactive Script Settings" (command), and when the Script UI view opens.
  Tested on the installed VS Code, not on 1.74 itself.
- README and `documentation/installation.md` list the prerequisites, including Python 3.9+ (from US-004). PowerShell 7 is
  not installed here; the `pwsh` prerequisite check was not run (the shim to Windows PowerShell 5.1 was used elsewhere).
