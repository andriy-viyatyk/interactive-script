# US-017 — Packaging: `@vscode/vsce`, esbuild bundle, no `uuid`

**Status:** completed 2026-12-05 · **Epic:** [EPIC-004](../../epics/EPIC-004.md) · **Prerequisite:** US-016, implemented first. Addresses [review §2 F and §3](../../reviews/extension-and-libs.md#f-dependencies-and-tooling) and [roadmap phase 4](../../roadmap.md#phase-4--tooling-and-ci). No artifact version bump, release, unit tests, test framework, or React changes.

## Goal

Ship one Node 16-compatible extension-host bundle with the existing webview and static assets, use the maintained VS Code packager, and remove the root and JS-library runtime dependency on `uuid`. Preserve tsc output for repros and compatibility with published libraries.

## Background

The root manifest has `engines.vscode: ^1.74.0`, empty `activationEvents`, `main: ./out/src/extension.js`, `vsce@^2.15.0`, `anser` and `uuid`. `tsc -p ./` emits `out/src`, `out/shared`, and `out/shared_internal`; `tools/repro/harness.js` loads individual emitted modules. `src/web-view/BaseView.ts` generates view IDs with `v4()`; `shared/ViewMessage.ts` generates message IDs with it. The JS library compiles `../shared` into its `dist`. This changes no protocol shape or version.

`webview-ui/tsconfig.app.json` includes `../shared`; browser runtime imports include `newMessage` in `webview-ui/src/components/OutputView/TestConsole.tsx` and shared command factories. A static Node `crypto` import in `ViewMessage` would affect the Vite browser bundle. The webview retains its own `uuid` until phase 5. VS Code 1.74's extension host uses Node 16; the build tool runtime is separate from the bundle target.

The installed old `node_modules/vsce/out/package.js` lines 876–888 requires `activationEvents` when `main` exists. The scoped package is not installed here. [vsce 2.32.0 validation](https://github.com/microsoft/vscode-vsce/blob/v2.32.0/src/package.ts#L1205-L1238) accepts its absence for engines >=1.74 and contributed commands, custom editors or views; this manifest has all three. Its [metadata](https://github.com/microsoft/vscode-vsce/blob/v2.32.0/package.json#L36-L38) specifies Node >=16, covering Node 20 and 24 for the tool. Pin `@vscode/vsce` to `2.32.0` and esbuild to `0.24.2`; verify the resolved tree locally on Node 24. US-018 covers Node 20 in CI. The scoped package's executable is still named `vsce`.

The lead captured the old `vsce ls` baseline: 283 files, including 195 under `node_modules/`. The lead records baseline VSIX bytes before implementation.

`tools/dev-instance/start.mjs` and `restart.mjs` call `npm run compile` for `--build`; neither hard-codes the old entry point. Start adds `--extensionDevelopmentPath` unless `--no-extension` is set and has no VSIX option. `restart --hard` currently loses startup options. `tools/repro/exthost.mjs` evaluates snippets in the host; some snippets use the main module only to get `vscode`, while others read internal modules unavailable in a bundle.

## Implementation Plan

- [x] **Bundle.** Add `tools/esbuild.mjs`:

  ```js
  import * as esbuild from 'esbuild';

  const production = process.argv.includes('--production');
  const watch = process.argv.includes('--watch');
  const options = {
    entryPoints: ['src/extension.ts'],
    outfile: 'out/extension.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node16',
    external: ['vscode'],
    sourcemap: !production,
    minify: production,
    logLevel: 'info',
  };
  if (watch) {
    const context = await esbuild.context(options);
    await context.watch();
  } else {
    await esbuild.build(options);
  }
  ```

  The bundle includes `anser`, shared modules and dynamic imports; Node built-ins remain external via `platform: 'node'`, and the host supplies `vscode`. Change root manifest fields/scripts as follows, retaining unrelated fields:

  ```jsonc
  // before
  "activationEvents": [],
  "main": "./out/src/extension.js",
  "scripts": {
    "vscode:prepublish": "tsc -p ./",
    "compile": "tsc -p ./",
    "start": "tsc -watch -p ./",
    "build": "vsce package"
  }
  // after: remove activationEvents entirely
  "main": "./out/extension.js",
  "scripts": {
    "vscode:prepublish": "npm run compile:production",
    "compile": "tsc -p ./ && node tools/esbuild.mjs",
    "compile:production": "tsc -p ./ && node tools/esbuild.mjs --production",
    "start": "tsc -watch -p ./",
    "watch:bundle": "node tools/esbuild.mjs --watch",
    "build": "vsce package --no-dependencies"
  }
  ```

  Fragments are illustrative; do not put comments in JSON. Keep `start` as the tsc watcher and run `watch:bundle` in a second terminal. Prepublish type-checks, emits tsc files, and writes the production bundle; later `npm run compile` restores a development bundle and map. esbuild does not type-check. Remove `vsce` and `uuid`, add `"@vscode/vsce": "2.32.0"` and `"esbuild": "0.24.2"` to devDependencies; keep `anser` for tsc-output harnesses. Do not bump artifact versions.
- [x] **Packaging exclusions.** Retain existing `.vscodeignore`, including `**/*.map` and `out/*.mjs`, and append this before → after delta:

  ```text
  # before: no tsc/node_modules exclusions
  # after: add these four patterns
  out/src/**
  out/shared/**
  out/shared_internal/**
  node_modules/**
  ```

  Do not add explanatory comments. Check both default `npx vsce ls` and the package with `--no-dependencies`; dependency discovery must not reintroduce modules. Include `out/extension.js`, `media/.vite/manifest.json`, referenced media assets, `icons/`, `icon.png`, `package.json`, `README.md`, and `LICENSE`. Maps, doc/tools/source and tsc emit must be absent. Adjust exclusions if the real list disagrees; do not exclude the Vite dot-directory manifest.
- [x] **UUID helper.** `shared/` is type-checked with Node types in the root and JS library, and without them in the webview. Create `shared/randomUUID.ts` with no Node imports or bare `require`:

  ```ts
  let fallback: (() => string) | undefined;

  export function setRandomUUIDFallback(fn: () => string): void {
      fallback = fn;
  }

  export function randomUUID(): string {
      const webCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
      if (webCrypto?.randomUUID) return webCrypto.randomUUID();
      if (fallback) return fallback();
      throw new Error("crypto.randomUUID is unavailable");
  }
  ```

  Before → after in `shared/ViewMessage.ts`:

  ```ts
  // before
  import { v4 } from "uuid";
  // ... commandId: commandId || v4(),
  // after
  import { randomUUID } from "./randomUUID";
  // ... commandId: commandId || randomUUID(),
  ```

  Preserve explicit IDs. In `src/web-view/BaseView.ts`, change `import { randomBytes } from "crypto"; import { v4 } from "uuid";` to `import { randomBytes, randomUUID } from "crypto";` and `id: string = v4()` to `id: string = randomUUID()`; the CSP nonce still uses `randomBytes`.

  Register Node's fallback before calls can generate IDs. In `src/extension.ts`, before → after, add these imports and the registration after the imports and before `activate`:

  ```ts
  // before: existing imports, then export function activate(...)
  // after: existing imports plus:
  import { randomUUID } from "crypto";
  import { setRandomUUIDFallback } from "../shared/randomUUID";

  setRandomUUIDFallback(randomUUID);
  // export function activate(...) follows
  ```

  In `interactive-script-js/index.ts`, before → after:

  ```ts
  // before: existing imports, then const ui = { ... }
  // after: existing imports plus:
  import { randomUUID } from "crypto";
  import { setRandomUUIDFallback } from "../shared/randomUUID";

  setRandomUUIDFallback(randomUUID);
  // const ui = { ... } follows
  ```

  Imports execute before the entry body: keep imported module initialization free of calls to `newMessage`; currently the shared command factories, host activation, JS UI methods and `handlers.ts` hello factory execute on later calls, not during import. Registration runs before `activateView` creates a view or a command can be handled, and before library consumers can call UI methods. `RunningProcess`/`CodeRunner` generate host messages after activation; `GridView` invokes `shared_internal/grid-editor-commands.ts` factories on view events after activation. Browser callers of those shared factories use Web Crypto. The JS library's compiled shared modules are a separate copy, so register there too.

  `tools/repro/harness.js` loads `RunningProcess` directly without `src/extension.ts`, so add registration before requiring host modules:

  ```js
  require(path.join(ROOT, "out/shared/randomUUID.js"))
    .setRandomUUIDFallback(require("crypto").randomUUID);
  ```

  Audit remaining direct Node-side imports of shared command factories or tsc modules after US-016; any standalone entry bypassing those initialization paths must register its own compiled shared copy first. Do not use `Math.random` or put Node imports in `shared/`. A browser lacking Web Crypto gets the explicit error.
- [x] Remove `uuid` from `interactive-script-js/package.json`. Node [`crypto.randomUUID` arrived in 14.17.0 and 15.6.0](https://nodejs.org/api/crypto.html#cryptorandomuuidoptions); Node 15.0–15.5 is an exception to a simple `>=14.17` range. Declare `"engines": { "node": ">=16" }` and document it in `interactive-script-js/README.md`: this is a contiguous supported range covering the fallback runtimes. It changes support metadata, not the package version. Lead regenerates root `package-lock.json` and `interactive-script-js/package-lock.json` with npm; do not edit lockfiles by hand. Leave `webview-ui` manifest and lockfile alone.
- [x] **Instructions.** In `.github/workflows/build-extension.yml`, change `npx vsce package --out interactive-script.vsix` to `npx vsce package --no-dependencies --out interactive-script.vsix`. Update `doc/agents-common.md` to name the scoped packager, bundle and tsc emit, and document both watch commands and installed-VSIX mode. Search `.github/workflows/*.yml`, root and nested READMEs and instructional task docs for `vsce` and `out/src/extension.js`; update stale actionable package/install/main-path instructions only. Historical reviews, completed tasks and epic decisions remain history. At investigation only the workflow and common guide have actionable `vsce` mentions. Recheck after US-016 lands.
- [x] **Adapt repros after US-016.** Its `tools/dev-instance/index.mjs` commands are `open`, `run [--separate]`, `panel [--tail N] [--json]`, `answer ...`, `script-stop`, and `exthost-eval '<js>' [--json]`. No product test-only exports. Repeat `rg -n 'require\.cache|out/src/extension' tools` after US-016:

  | File | Current check and decision |
  |---|---|
  | `tools/repro/state.js` | Reads private view and runner state. Retire with a header note explaining it is incompatible with bundling; E7/E8 are covered by US-016 `run`/`panel` and `answer` after hide/show twice. |
  | `tools/repro/view-toggle.js` | Invokes view remove/focus; change only how it obtains `vscode`, using US-016 extension-host access. Keep its behavior. |
  | `tools/repro/grid-open.js` | Opens `sample.grid.json` with `vscode.openWith`; change only `vscode` access and replace the hard-coded `c:/projects/...` path with a repo-derived URI. |
  | `tools/repro/window-grid-twice.js` | Calls a private handler twice. Replace with a small fixture issuing two real `ui.window.showGrid` requests titled `Report` with distinct rows, run it using US-016 `run`, then use `exthost-eval` to list open `Report*.grid.json` documents and inspect valid JSON, distinct documents and respective rows (E5). |
  | `tools/repro/grid-edit.js`, `grid-save.js` | Edit/save a grid TextDocument; change only how they obtain `vscode` using US-016 extension-host access. Retain E13 grid webview counter/edit checks and restore saved data. |
  | `tools/repro/exthost.mjs` | Generic evaluator with a stale comment about internals. US-016 folds it into host eval; remove or update remaining references to match that implementation. |
  | `tools/repro/harness.js`, `e2e.js`, other direct `out/src` consumers | Keep on separately emitted tsc output, with the harness fallback registration above: these run outside the extension host with a stub and exercise real `RunningProcess`. Do not redirect them to the bundle. |

  Use US-016's extension-host access to identify the actual extension via `vscode.extensions.getExtension('andriy-viyatyk.interactive-script')` and its package `main`, rather than an ambiguous substring search. Use `exthost-eval` to run the expressions. Verify behavior in both dev-host and installed-VSIX mode.
- [x] **Installed VSIX.** If US-016 has not supplied one, add `--vsix <path>` to `tools/dev-instance/start.mjs`: register `vsix` as a value flag, reject a missing path and incompatible `--no-extension`, resolve the path, and after `--fresh` clears directories but before launch install with the matching VS Code CLI: `code --user-data-dir <userDataDir> --extensions-dir <extensionsDir> --install-extension <absolute-vsix> --force`. Wait and check exit status. Resolve the CLI corresponding to `VSCODE_EXECUTABLE` (Windows: `bin/code.cmd` beside the chosen `Code.exe` installation); safely pass paths containing spaces and fail clearly if unavailable. Launch without `--extensionDevelopmentPath`, retain isolated ports/profile, and store mode/path so `restart --hard` retains it or explicitly rejects hard restart in this mode. Update usage and README. An already-running instance must reject a requested VSIX with a stop-first instruction, not ignore it. `--build` still runs compile but does not rebuild a packaged VSIX; repackage/reinstall to test changes.

## Implementation notes

At runtime, first check the esbuild bundle and VSIX file list, then verify the random UUID fallback with the global crypto value hidden. Next exercise `start --fresh --vsix` using a VSIX path with spaces, confirm the extension loads from the isolated extensions directory, and run the duplicate `window.showGrid` repro through the new dev-instance commands.

## Concerns

- Verify the packager and locked transitive dependencies on local Node 24; its direct engine alone does not guarantee the tree. Node 20 CI belongs to US-018. Adjust tool pin/lock resolution if necessary, not the extension engine or artifact versions.
- Node fallback registration must precede every generated shared message, including standalone tsc harnesses, and the browser bundle must contain no Node crypto import or polyfill. Browsers without Web Crypto fail explicitly. IDs remain cryptographic v4 strings.
- `vsce ls` and package can differ through prepublish and dependency discovery. Inspect the actual VSIX too. Packaging may leave a stale development map on disk; ignore rules must exclude it.
- The isolated profile must execute the installed VSIX. A development-host pass alone does not prove packaging. Integrate with US-016's actual interface. No unresolved design questions remain.

## Acceptance Criteria

The epic lead runs these checks; this planning session cannot run npm, spawn VS Code, or execute repros. Record commands, results, runtime versions and before/after VSIX byte counts in the implementation handoff.

1. On local Node 24 with clean installs using regenerated root and JS-library lockfiles, `npm run compile` succeeds and produces `out/extension.js`, its development map and the three tsc directories. Confirm `start --build` and `restart --build` run this compile and the new entry in development; check `watch:bundle` produces `out/extension.js`. `target: 'node16'` matches the VS Code 1.74 extension-host target; US-018 covers Node 20 CI.
2. `cd webview-ui && npm run build` passes, including `tsc -b`; inspect its output for absence of Node `crypto` imports and crypto polyfills, and exercise a webview action using `newMessage`. On Node 24 exercise both fallback and global paths. In a fresh Node process hide the global **before loading** `out/shared/ViewMessage.js` using `Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true })`; call `newMessage` without registration and check the clear error, then register `require('crypto').randomUUID` via the same `out/shared/randomUUID.js` module and check generated IDs are distinct valid v4 strings and explicit IDs are retained. In a separate fresh process leave the global available and check generation without registration. Exercise the extension and JS library entry registrations with the global hidden, including `RunningProcess` and `shared_internal` grid message creation and the direct tsc harness; verify no missing-fallback error. Build the JS library (`cd interactive-script-js && npm run build`); in `demo/` use `npm install --no-save --no-package-lock ../interactive-script-js`, verify resolution points to that local build, then run `demo/index.ts` and check output and dialogs. Confirm root/JS-library manifests and lockfile root package records no longer declare direct `uuid`; unrelated transitive copies may remain and webview's direct dependency remains.
3. `npx vsce ls` lists the bundle, `media/.vite/manifest.json` and referenced assets, icons, manifest, README and license, with no `node_modules/`, `out/src/`, `out/shared/`, `out/shared_internal/`, or maps at any depth. Run `npm run build` (`vsce package --no-dependencies`) and inspect the resulting VSIX for the same assertions, main `./out/extension.js`, and absent `activationEvents`. Record the after file count, node_modules count and VSIX bytes against the lead's 283-file / 195-node_modules baseline and recorded before bytes.
4. In PowerShell set `$env:DEV_INSTANCE='epic4'`, `$env:DEV_CDP_PORT='9403'`, `$env:DEV_INSPECT_PORT='9404'`; stop an existing instance, then `node tools/dev-instance/index.mjs start --fresh --vsix <path-to-built-vsix>`. Check the active extension path is inside `.vscode-test/dev-instance-epic4/ext`, not the repo, and its entry is the installed bundle. Run `demo/index.ts`, `python_demo/demo.py`, and `powershell_demo/demo.ps1` via US-016 open/run/panel/dialog commands, answer dialogs and check output and completion. Exercise the view-toggle and grid cases in the table. Keep the instance running for the compatibility checks below, then stop it. Ensure the JS demo uses the locally built library for its library check.
5. Follow `tools/repro/compat/README.md`: install old npm 1.0.7, PyPI 1.0.7 and PowerShell 1.0.1 copies, run all three `REPLY=ok` `e2e.js` cases and check each `compat … done` and exit 0; also run all three through the installed VSIX and answer dialogs. Run representative `e2e.js` tsc consumers including `tools/repro/js-console-unsubscribe.js` and `tools/repro/odd names/report%OS%.js` with documented inputs, checking behavior and exit status. Use PowerShell `$env:REPLY='ok'` rather than Unix assignment. Confirm ported E5/E7/E8/E13 checks and retained grid-counter checks against the bundle. Restore edited sample data.

## Verification (Claude, 2026-12-05)

Windows 11, Node 24.18.0, npm 11.16, Python 3.12, test instance `DEV_INSTANCE=epic4` (CDP 9403, inspector 9404).

- Lockfiles regenerated with `npm install` (root, `interactive-script-js`); neither contains `node_modules/uuid`. npm
  11's allow-scripts mode skips the install scripts of `esbuild`, `@vscode/vsce-sign` and `keytar`: esbuild runs from
  its platform package (`npx esbuild --version` 0.24.2) and packaging does not need the other two (signing and
  Marketplace login only).
- `npm run compile` from an empty `out/`: tsc emit (`out/src`, `out/shared`, `out/shared_internal`) plus
  `out/extension.js` (112 KB) and its map. `npm run watch:bundle` builds and watches.
- `webview-ui` `npm run build` (runs `tsc -b` over `shared/`) passes; no `crypto` import or Node polyfill in
  `media/assets`.
- UUID helper on Node 24 with the compiled `out/shared`: Web Crypto path gives v4 ids, an explicit id is kept; with
  `globalThis.crypto` hidden and no fallback it throws "crypto.randomUUID is unavailable"; with the Node fallback
  registered it gives distinct v4 ids.
- Packaging: `npx vsce ls --no-dependencies` lists 24 files (no `node_modules/`, `out/src`, `out/shared*`, maps);
  `npm run build -- --out …` packages **26 files, 350,059 bytes** (baseline with `vsce@2.15`: 280 files, 195 of them
  under `node_modules/`, 492,103 bytes). In the archive: `main` `./out/extension.js`, no `activationEvents`, version
  still `1.0.10-dev`, minified 47 KB bundle.
- Installed VSIX (`start --fresh --vsix`): the active extension path is
  `.vscode-test/dev-instance-epic4/ext/andriy-viyatyk.interactive-script-1.0.10-dev`; the JS demo (bottom panel,
  three `Next`, `Yes`, `Maybe`, text `café Привіт`), the Python demo (`--separate`, same answers) and the PowerShell
  demo (`--separate`) all end with `exit code 0`.
- Ported repros against the installed bundle: `grid-open.js` opens the grid editor; the
  `window-grid-twice-fixture.js` run gives `Report.grid.json` and `Report-2.grid.json` with rows 1 and 2 (E5);
  `view-toggle.js` hide/show twice, then a run works (E7/E8); `grid-edit.js` makes the document dirty and
  `grid-save.js` saves it (sample file restored with `git checkout`).
- Development host: `start --build` rebuilds the bundle and runs `hello.js` to `exit code 0` from the repo folder.
- `e2e.js` (tsc output, fallback registered in `harness.js`): the three compat fixtures (npm/PyPI 1.0.7, PowerShell
  1.0.1) reach `compat … done` and `exit code 0`; `js-console-unsubscribe.js` and `odd names/report%OS%.js` exit 0;
  `js-lifetime.mjs` passes.

Fixes made by Claude during verification:

- `tools/dev-instance/extension-host.mjs`: the main module is found by package identity (`publisher.name` and `main`
  of the module's own `package.json`) instead of the repo path, so installed-VSIX mode works; activation goes through
  the palette's "Focus on Script UI View" (inferred `onView` activation) instead of opening the settings editor.
- `exthost-eval` binds `vscode` to this extension's API (a block-scoped binding, so statements like `throw` still
  work); the ported repros use that binding instead of `require("vscode")` (unavailable in the inspector) and no longer
  repeat the lookup or use `require` after an `await`.
- `answer` recognizes an open dialog by enabled `.dialog-buttons` buttons or an editable text field; a plain grid
  output was taken for a select-record dialog.
- The window-grid fixture moved from `demo/` (user-facing demos) to `tools/repro/window-grid-twice-fixture.js`.
- Stale generated copies of the library still required `uuid` and had to be rebuilt: `interactive-script-js/dist`
  (`npm run build`) and `tools/repro/.jslib` (`npx tsc -p interactive-script-js/tsconfig.json --outDir
  tools/repro/.jslib`).
- `doc/agents-common.md`: `npx vsce ls --no-dependencies`, the `exthost-eval` binding.

## Files Changed

Expected implementation: root `package.json`, `package-lock.json`, `.vscodeignore`, new `tools/esbuild.mjs`, `shared/randomUUID.ts`, `shared/ViewMessage.ts`, `src/extension.ts`, `src/web-view/BaseView.ts`, `interactive-script-js/index.ts`, `interactive-script-js/package.json`, `interactive-script-js/package-lock.json`, `interactive-script-js/README.md`, `.github/workflows/build-extension.yml`, `doc/agents-common.md`, `tools/dev-instance/start.mjs`, `restart.mjs`, `index.mjs`, its README/state as needed, `tools/repro/harness.js`, and the other repro scripts/callers above plus a behavior-level grid fixture. Update other instructional references only if the post-US-016 search finds them. This plan is the only file changed in the planning session; the dashboard already links the task.

No changes: artifact versions; `tsconfig.json` emit layout; the harness's `out/src` imports; `webview-ui` code, manifest and lockfile; React, Python and PowerShell libraries and protocol definitions; historical review/task records. Generated `media/`, `out/`, VSIX and demo runtime data are verification artifacts, not source changes to commit.
