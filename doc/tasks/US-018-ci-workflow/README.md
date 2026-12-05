# US-018 — CI workflow

**Status:** completed 2026-12-05 · **Epic:** [EPIC-004](../../epics/EPIC-004.md) · **Prerequisites:** US-016 and US-017 implemented. Addresses [review §2 G and §3, Workflows](../../reviews/extension-and-libs.md#g-ci), [roadmap phase 4](../../roadmap.md#phase-4--tooling-and-ci), and the lint finding in [EPIC-001](../../epics/EPIC-001.md). The dashboard already links this task.

## Goal

Build and check all four artifacts on Windows for every push and pull request, and upload a VSIX. CI never publishes. Keep publishing restricted to the existing package tags and Python manual dispatch. No version bumps, unit tests, test framework, GUI, or new React code.

## Background

US-016 makes `e2e.js` exit 1 on timeout and 2 on bad usage; successful harness exit only means `script.stop` was observed, so a fixture's output and child exit must also be checked. US-017 specifies `npm run compile` as tsc plus esbuild, and `npm run build` as `vsce package --no-dependencies`; root and JS-library `uuid` are removed. This planning checkout still shows the old manifests and old extension workflow, so those post-US-017 facts must be checked in the implementation checkout rather than inferred from this snapshot. CI uses Node 24, matching the lead's local Node 24.18.0 and supporting the native TypeScript fixture. Publishers retain their existing Node 20 setup unchanged. CI uses Python 3.11; the lead verifies locally with Python 3.12 and records that difference. `tools/dev-instance/` requires a VS Code GUI and is deliberately outside this job.

All three `package-lock.json` files exist. In this snapshot root and webview lock root dependency records match their manifests by inspection; the JS lock says version `1.0.2` while its manifest says `1.0.7`, and still contains `uuid`. US-017 is to regenerate root and JS locks; the lead must check all three against the actual post-US-017 manifests and run `npm ci` on Node 24, regenerating any inconsistent lock with npm, never manually editing it or bumping versions. A root install is essential before the JS build: its `tsc` resolves from root `node_modules/.bin`, since the library has no TypeScript dependency of its own.

The existing `.github/workflows/build-extension.yml` builds an artifact on `ext-v*` and manual dispatch. Delete it: unfiltered `push` in the new workflow includes tags, and its manual dispatch and artifact replace both entry points. Existing `publish-js.yml` is **js-v tags only** (no manual trigger); `publish-python.yml` is **py-v tags plus manual**. Preserve these exact triggers, rather than adding a publisher on branch pushes. Python has no npm install to replace. Both publishing workflows must continue to build, but never exercise their publish steps during validation.

Documentation audit: `doc/agents-common.md` Releases currently groups `ext-v*`, `js-v*`, and `py-v*` as release workflows; correct it to describe CI artifact for extension tags and the two publishers. `doc/roadmap.md` phase 1 mentions those tags and phase 4 describes CI; clarify the extension tag uses CI there. No explicit `build-extension.yml` reference exists in root `README.md`, library READMEs or `documentation/`; root README does not document building, so no edit is needed. The review and old epic/task documents are historical, not instructions to rewrite. Re-run the search at implementation in case US-017 added actionable references.

## Implementation Plan

- [x] Confirm the US-017 scripts, manifests and locks; they are present and the three package locks are retained. Keep the webview's own `uuid`. The lead runs the ordered checks below in the Windows working tree.
- [x] Add the local JS library install step for the lifetime check using the absolute Windows path and explicit `--prefix`, `--no-save` and `--no-package-lock` options. The lead confirms package resolution and no unintended tracked changes when running CI checks. See [US-012](../US-012-js-module-and-lifetime/README.md).
- [x] Add `.github/workflows/ci.yml` as specified below. `github.ref` separates tag and branch refs; include the event name to avoid a PR run cancelling its push run, while newer runs for the same event/ref cancel older ones. No branch or tag filters are present. Setup-node's cache is keyed by all three locks; it caches npm downloads, not `node_modules`. Python 3.11 matches the existing publisher. The baseline is read from full history; fail if unavailable. `pwsh` is the Windows runner default, and native command failures fail the GitHub step.

  ```yaml
  name: CI
  on:
    push:
    pull_request:
    workflow_dispatch:

  permissions:
    contents: read

  concurrency:
    group: ci-${{ github.event_name }}-${{ github.ref }}
    cancel-in-progress: true

  jobs:
    build:
      runs-on: windows-latest
      steps:
        - uses: actions/checkout@v4
          with:
            fetch-depth: 0
        - uses: actions/setup-node@v4
          with:
            node-version: '24'
            cache: npm
            cache-dependency-path: |
              package-lock.json
              webview-ui/package-lock.json
              interactive-script-js/package-lock.json
        - uses: actions/setup-python@v5
          with:
            python-version: '3.11'
        - name: Install root dependencies
          run: npm ci
        - name: Install webview dependencies
          working-directory: webview-ui
          run: npm ci
        - name: Install JS library dependencies
          working-directory: interactive-script-js
          run: npm ci
        - name: Compile extension
          run: npm run compile
        - name: Build webview
          working-directory: webview-ui
          run: npm run build
        - name: Lint webview
          working-directory: webview-ui
          run: npm run lint
        - name: Build JS library
          working-directory: interactive-script-js
          run: npm run build
        - name: Install local JS library for repros
          shell: bash
          run: npm install --prefix tools/repro --no-save --no-package-lock "$(cygpath -m "$PWD/interactive-script-js")"
        - name: Check JS import and lifetime
          run: node tools/repro/js-lifetime.mjs
        - name: Install Python build frontend
          run: python -m pip install build
        - name: Build Python package
          working-directory: interactive-script-py
          run: python -m build
        - name: Install wheel and import
          shell: pwsh
          run: |
            python -m venv "$env:RUNNER_TEMP/interactive-script-wheel"
            $wheel = @(Get-ChildItem interactive-script-py/dist/*.whl)
            if ($wheel.Count -ne 1) { throw 'Expected exactly one wheel' }
            & "$env:RUNNER_TEMP/interactive-script-wheel/Scripts/python.exe" -m pip install $wheel[0].FullName
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            & "$env:RUNNER_TEMP/interactive-script-wheel/Scripts/python.exe" -c "import interactive_script_py; print(interactive_script_py.__file__)"
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        - name: Check protocol versions
          run: node tools/protocol-check.mjs
        - name: Restore PowerShell parity baseline
          shell: bash
          run: |
            mkdir -p tools/repro/.compat && git show 211be90:powershell_demo/interactive-script-ps.ps1 > tools/repro/.compat/interactive-script-ps-head.ps1
        - name: Check PowerShell wire parity
          run: node tools/repro/ps-parity/ps-parity.mjs
        - name: Check headless extension fixtures
          run: node tools/repro/ci.mjs
        - name: Check webview CSV behavior
          run: node tools/repro-webview/run.mjs 02-csv.ts
        - name: Check webview grid model
          run: node tools/repro-webview/run.mjs 04-grid-model.ts
        - name: Package VSIX
          run: npm run build -- --out interactive-script.vsix
        - uses: actions/upload-artifact@v4
          with:
            name: interactive-script-vsix
            path: interactive-script.vsix
            if-no-files-found: error
  ```

- [x] Add the small data-driven `tools/repro/ci.mjs` below. It runs the real tsc-output host harness and requires both the fixture marker and the host's child `exit code 0`; it rejects timeout, nonzero harness status, spawn errors and missing markers. Its outer timeout also bounds a broken harness. Add cases only with deterministic assertions; it is a repro runner, not a framework.

  ```js
  import { spawnSync } from 'node:child_process';

  const cases = [
    { file: 'tools/repro/hello.js', required: ['hello from hello.js', 'exit code 0'] },
    { file: 'tools/repro/py-unicode-out.py', required: ['print: café 100€', 'print: Привіт', 'exit code 0'] },
    { file: 'tools/repro/ps-burst.ps1', required: ['message 300', 'plain output after the burst', 'finished', 'exit code 0'] },
  ];
  let failed = false;
  for (const { file, required, env = {} } of cases) {
    const result = spawnSync(process.execPath, ['tools/repro/e2e.js', file, '20000'],
      { encoding: 'utf8', timeout: 25000, windowsHide: true, env: { ...process.env, ...env } });
    const output = (result.stdout ?? '') + (result.stderr ?? '');
    process.stdout.write(output);
    const missing = required.filter((text) => !output.includes(text));
    if (result.error || result.status !== 0 || output.includes('TIMEOUT') || missing.length) {
      console.error(`${file}: failed; status=${result.status}, error=${result.error ?? 'none'}, missing=${missing.join(', ')}`);
      failed = true;
    }
  }
  if (failed) process.exitCode = 1;
  ```

- [x] In `webview-ui/src/common/classes/view.tsx`, make only the following type changes (six `Symbol` occurrences, plus one empty interface); remove the now obsolete empty-interface eslint-disable comment. No runtime or React changes:

  ```ts
  // Before → after, at both viewId fields, the map key and its constructor type,
  // and the registerView and renderView parameters:
  Symbol  // → symbol

  // Before:
  export interface IDialogViewData<
      M extends TDialogModel<T> = TDialogModel,
      T = any
  > extends IViewData<M, T> {}
  // After:
  export type IDialogViewData<
      M extends TDialogModel<T> = TDialogModel,
      T = any
  > = IViewData<M, T>;
  ```

  ESLint uses recommended JS, TypeScript and React hooks rules for all `*.ts`/`*.tsx`, ignores `dist`, disables explicit-any and rules-of-hooks, and treats refresh-only exports as warnings. The seven errors are a historical observation, not a current lint result: the lead must run the full lint and resolve any additional errors without suppressing rules or changing behavior, or report an actual blocker.
- [x] Delete `.github/workflows/build-extension.yml`. In `.github/workflows/publish-js.yml`, change both root and `interactive-script-js` `npm install` steps to `npm ci`; preserve order, build, publisher, registry configuration, secrets and existing tag-only trigger. `.github/workflows/publish-python.yml` already has no `npm install`; preserve its tag/manual triggers and OIDC publisher. Lead verifies builds locally without invoking either publisher. Do not add manual dispatch to JS or any branch publishing trigger. Also rename the deprecated Python publisher input to `packages-dir`, preserving its value.
- [x] Add a short CI section to `doc/agents-common.md`: Windows job, all push/PR/manual triggers, checks and artifact, release workflow distinction, and CI never publishes. Correct Releases wording and the roadmap phase 1 tag wording as described above. Check root README and documentation again; edit only newly stale actionable references. Do not update historical review findings.

## Implementation notes

The implementation and static workflow review are complete. Per the lead's instruction, no build, repro, lint, package, or actionlint commands were run here; the lead must record their results in the Acceptance Criteria after running them. The Python publisher input was also renamed from `packages_dir` to `packages-dir` with the same value.

## Concerns

Repro inventory and selection (all selected checks are headless, local after dependency installation, and expected to work on Windows/Node 24; the lead must confirm):

| Script or group | Decision and evidence |
|---|---|
| `tools/protocol-check.mjs` | Include: compares three local literals and exits 1 on mismatch or read error. |
| `tools/repro/ps-parity/ps-parity.mjs` and `all-members.ps1` | Include: `powershell.exe` 5.1 runs both files, compares command streams and child codes, exits 1 on differences or timeout. Needs the pre-EPIC-003 file from commit `211be90`, not the published-package installs. Checkout full history and create `.compat/interactive-script-ps-head.ps1` as above; verify that commit remains available and the known single-checkbox difference described in compat README does not cause a failure. A mismatch must be investigated, not hidden. Plain-output differences are diagnostic only. `new-members.ps1` is a separate manual scenario, not this comparator. |
| `tools/repro/e2e.js`, `harness.js`, `hello.js`, `py-unicode-out.py`, `ps-burst.ps1` | Include through `ci.mjs`: assert the listed JS, Python and PowerShell output markers and each child exit. Python uses the local library via the harness's `PYTHONPATH`; PowerShell loads its local library and needs no reply. Compile first. Other fixtures (lifecycle, Unicode, process, grid, timing, odd names and raw input) are scenarios or inputs for a human/other harness; many print results, wait for replies, measure time, require VS Code, or deliberately run forever. They are excluded until separately asserted. `long-running.*` is intentionally a timeout case. |
| `tools/repro/js-lifetime.mjs` and `js-import-*` / `js-lifetime-*` | Include: bounded child processes and explicit assertions fail nonzero. Node 24 executes `js-import-ts.ts` natively. Install the built local package into `tools/repro/node_modules` first so package-name imports resolve; the other files are its fixture inputs. |
| `tools/repro-webview/run.mjs` + `02-csv.ts`, `04-grid-model.ts` | Include: local esbuild bundles production sources to `out/*.mjs`; assertions/throws make failures nonzero. 04 supplies DOM/window stubs; no actual GUI. Run after webview install and compile. |
| `tools/repro-webview/01-display-and-parse.ts`, `03-state-perf.ts`, `05-dep-sizes.mjs` | Exclude respectively: prints values without assertions; asserts machine-dependent 1000 ms timing thresholds; prints dependency sizes without assertions. `cdp-tool.mjs` requires a live GUI/CDP target; `fixtures/` are inputs. |
| `tools/repro/vs.mjs`, `exthost.mjs`, grid CDP helpers and dev-instance | Exclude: live VS Code/inspector or GUI required, and dev-instance requires Node >=22. `shim/pwsh.cmd` is a launch helper, `pystub/` a fixture dependency, not standalone checks. |
| `tools/repro/compat/` | Exclude published-library checks: npm/PyPI installs and historical PowerShell download/setup introduce network and external availability; they remain manual compatibility checks. The separate parity baseline above uses repository history only. |

The `e2e.js` global uncaught handler logs rather than fails, making the required markers essential. Validate the runner by temporarily asking for an impossible marker and confirming exit 1; restore it before committing. Confirm byte-exact `ps-parity` baseline and both webview cases on Windows; static inspection is not runtime evidence. `python -m build` downloads its isolated backend unless cached; ordinary dependency installation is allowed, unlike network-dependent published-library compatibility scenarios. Remove the explicitly named local `interactive-script-py/dist` before building so exactly one wheel is selected. The wheel import runs from repository root, outside the package source directory.

## Acceptance Criteria

The epic lead runs the following in Git Bash from the **working tree** on `refactoring`, with local Node 24.18.0, Python 3.12 and post-US-017 locks; CI itself uses Python 3.11. Both PowerShell editions must be available. The three `npm ci` commands reinstall their respective `node_modules`. The explicitly named `interactive-script-py/dist` is removed before building; preserve any wanted local artifacts first. Do not push, trigger a workflow, publish, or run a VS Code instance. `set -e` stops on failure; run in CI order:

```bash
set -e
node --version
npm --version
python --version
powershell.exe -NoProfile -Command '$PSVersionTable.PSVersion.ToString()'
pwsh -NoProfile -Command '$PSVersionTable.PSVersion.ToString()'
npm ci
(cd webview-ui && npm ci)
(cd interactive-script-js && npm ci)
npm run compile
(cd webview-ui && npm run build && npm run lint)
(cd interactive-script-js && npm run build)
npm install --prefix tools/repro --no-save --no-package-lock "$(cygpath -m "$PWD/interactive-script-js")"
node -e "console.log(require.resolve('interactive-script-js', { paths: ['./tools/repro'] }))"
node tools/repro/js-lifetime.mjs
python -m pip install build
rm -rf -- interactive-script-py/dist
(cd interactive-script-py && python -m build)
wheel_env="$(mktemp -d "${TMPDIR:-/tmp}/interactive-script-us018-wheel.XXXXXX")"
python -m venv "$(cygpath -m "$wheel_env")"
shopt -s nullglob
wheels=(interactive-script-py/dist/*.whl)
if [ "${#wheels[@]}" -ne 1 ]; then echo 'Expected exactly one wheel' >&2; exit 1; fi
"$wheel_env/Scripts/python.exe" -m pip install "${wheels[0]}"
"$wheel_env/Scripts/python.exe" -c 'import interactive_script_py; print(interactive_script_py.__file__)'
node tools/protocol-check.mjs
mkdir -p tools/repro/.compat && git show 211be90:powershell_demo/interactive-script-ps.ps1 > tools/repro/.compat/interactive-script-ps-head.ps1
node tools/repro/ps-parity/ps-parity.mjs
node tools/repro/ci.mjs
node tools/repro-webview/run.mjs 02-csv.ts
node tools/repro-webview/run.mjs 04-grid-model.ts
npm run build -- --out interactive-script.vsix
test -f interactive-script.vsix
```

Then validate YAML locally with actionlint in a **fresh scratch venv**, and inspect both remaining publisher trigger blocks and job steps. `actionlint-py` supplies the `actionlint` executable; GitHub Actions setup and upload are validated by syntax/configuration inspection, not by launching a run:

```bash
lint_env="$(mktemp -d "${TMPDIR:-/tmp}/interactive-script-us018-actionlint.XXXXXX")"
python -m venv "$(cygpath -m "$lint_env")"
"$lint_env/Scripts/python.exe" -m pip install actionlint-py
"$lint_env/Scripts/actionlint.exe" .github/workflows/ci.yml .github/workflows/publish-js.yml .github/workflows/publish-python.yml
rg -n 'push:|tags:|workflow_dispatch:|npm (install|ci)|publish' .github/workflows
```

- [x] Record actual command results, Node 24.18.0 and local Python 3.12 versions (CI uses 3.11), lint results, and artifact existence; confirm JS resolution uses the local library, wheel import path is under the scratch venv and VSIX contains the bundled entry and media. Confirm a deliberately missing runner marker fails, then restore it.
- [x] Both publishers build from clean installs without publishing; only `js-v*` or `py-v*` tag pushes and the existing Python manual dispatch can reach publication. CI has no publish step, uses read-only contents permission, uploads the named VSIX, and runs on branch and tag pushes, PRs and manual dispatch. Validate `actionlint` passes.
- [x] No unresolved design decision remains. Any unexpected extra lint error, unsupported Node 24 dependency, missing historical commit or failing repro must be resolved or reported with evidence before implementation is considered complete.

## Verification (Claude, 2026-12-05)

Every step of `ci.yml` run locally in order in Git Bash in the working tree (Windows 11, Node 24.18.0, npm 11.16,
Python 3.12.10, Windows PowerShell 5.1), each exit code checked: `npm ci` ×3, `npm run compile`, webview build,
webview lint (**0 errors**, 27 warnings; warnings do not fail it), JS library build, local library install into
`tools/repro/node_modules` (no tracked file changed), `js-lifetime.mjs` passed, `python -m build` (sdist + wheel
1.0.7), wheel installed in a fresh venv and imported from its `site-packages`, `protocol-check.mjs` (protocol 2 on all
three sides), parity baseline via `git show 211be90:…` in bash, `ps-parity.mjs`, `ci.mjs` (three fixtures, each
`exit code 0`), `repro-webview` `02-csv.ts` and `04-grid-model.ts`, `npm run build -- --out interactive-script.vsix`
(26 files, 350,059 bytes).

- `actionlint` 1.7.12 (`actionlint-py` in a scratch venv) passes on `ci.yml`, `publish-js.yml`, `publish-python.yml`.
- Triggers read back: `ci.yml` push / pull_request / workflow_dispatch, `contents: read`, no publish step;
  `publish-js.yml` only `js-v*` tags; `publish-python.yml` only `py-v*` tags and manual dispatch. No workflow that
  publishes can run on a branch push. Nothing was pushed and no workflow was triggered.
- Negative checks: `ci.mjs` with an impossible marker exits 1 (`missing=impossible marker`); `ps-parity.mjs` against a
  scratch copy of the library with `log.warn` renamed exits 1.

Fixes made by Claude during verification:

- `tools/repro/ps-parity/ps-parity.mjs` exited 1 on the one documented, intended difference (a single checkbox item sent
  as a bare object by the old file, as a one-element array now), which would have failed CI on every run. It now
  recognizes exactly that difference (`isExpectedDifference`), reports it, and still fails on anything else;
  `tools/repro/compat/README.md` says so.
- Not run here: the workflow itself on GitHub (`windows-latest` with Node 24 and Python 3.11); the user pushes after the
  epic. The first CI run is the real check of runner-specific details (npm cache paths, `cygpath` in the runner's Git
  Bash).

## Files Changed

Implemented: added `.github/workflows/ci.yml` and `tools/repro/ci.mjs`; deleted `.github/workflows/build-extension.yml`; edited `.github/workflows/publish-js.yml`, `.github/workflows/publish-python.yml`, `webview-ui/src/common/classes/view.tsx`, `doc/agents-common.md`, `doc/roadmap.md`, and this task document. No lockfile or README changes were needed.

No changes to artifact versions, product behavior, Python/PowerShell/JS library source, protocol, React components, release triggers, historical review/epic/task records, or test frameworks. Build outputs, `.compat/`, VSIX and scratch venvs are local verification artifacts.
