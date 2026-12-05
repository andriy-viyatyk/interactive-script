# US-012: JS module shape and script lifetime

**Epic:** [EPIC-003, task 1](../../epics/EPIC-003.md) · **Status:** completed 2026-12-05

## Goal

Make the JS library's default and named imports work with ts-node, native Node TypeScript/ESM and CommonJS; let scripts exit naturally when no library request or subscription is outstanding; and add the correctly spelled `Progress.completeWhenPromise` while retaining the old spelling. Do not bump or publish a version.

## Background

[EPIC-002's findings](../../epics/EPIC-002.md#found-not-in-scope) identify native TypeScript's default-import mismatch and the lingering process. [Roadmap phase 3](../../roadmap.md#phase-3--protocol-and-libraries) and [review refactoring C](../../reviews/extension-and-libs.md) also identify the spelling issue. The lifetime findings require the new repros below; the existing `js-console-unsubscribe.js` and `js-console-loop.js` cover the separate [E12](../../reviews/extension-and-libs.md) host redirection issue, deferred to US-015.

`interactive-script-js/tsconfig.json` compiles `index.ts`, `src/` and `../shared` as CommonJS into `dist/`, with declarations; package `main` and `types` point into `dist/interactive-script-js/`. `index.ts` exports `ui` as default and five named values. TypeScript's CommonJS output sets `exports.default`, so Node's native ESM default is the entire CommonJS exports object. ts-node normally compiles the import to CommonJS. `src/code-runner/processLaunch.ts:160`–177 selects local ts-node, then PATH ts-node, then Node with type stripping for `.ts`; lines 200–204 run `.js` with Node. Native Node ignores `demo/tsconfig.json` and detects ESM from `import` in `demo/index.ts`. The extension does not launch `.mjs` as a script; exercise that case directly with Node.

The lifetime problem is conditional, not an unconditional import side effect: `src/handlers.ts:18`–22 creates a readline interface on `process.stdin` only for a request or subscription (lines 47–59). The interface resumes stdin; closing it at lines 26–30 when the map becomes empty pauses the stream but leaves the underlying pipe handle referenced when the host keeps stdin open. Claude confirmed that a script awaiting `ui.dialog.confirm` and logging after its reply hangs with the current build, and that adding `process.stdin.unref()` after `rl.close()` makes it exit 0. A log-only script never creates that reader. Verify the transitions with an open stdin pipe, not a terminal at EOF. `send()` at lines 6–8 writes commands to stdout, and the host's `RunningProcess` drains stdout through `close` before reporting exit. `demo/index.ts` currently forces `process.exit(0)`, which can truncate buffered writes.

## Implementation Plan

- [x] **Keep the CommonJS entry for all consumers.** In `interactive-script-js/index.ts`, retain the existing TypeScript exports and append an assignment after them. Before → after:

  ```ts
  // Before
  export default ui;
  export { Progress, StyledText, styledText, namedColors, PackedGridArray };

  // After
  export default ui;
  export { Progress, StyledText, styledText, namedColors, PackedGridArray };
  Object.defineProperty(ui, "__esModule", { value: true });
  module.exports = Object.assign(ui, {
      default: ui, Progress, StyledText, styledText, namedColors, PackedGridArray,
  });
  ```

  `require("interactive-script-js")` now returns `ui` itself; `.default` remains the same object for existing consumers and TypeScript's CommonJS output. The marker makes ts-node with `esModuleInterop: true` use `.default` rather than wrap the object; without it the generated access is also `.default`. Named properties remain available. Declaration emit still derives from the TypeScript exports; verify types by compiling the import fixture. The marker and self-reference are deliberately non-protocol metadata, not serialized commands.

  Claude verified this CommonJS shape on Node 24 with native ESM default and named imports, native `.ts`, and `require()`. Verify all five named values against the actual tsc output. Keep `interactive-script-js/package.json` unchanged: its existing `main`, `types`, `files`, build script and version remain in effect, with no `exports` map. This preserves existing package resolution and deep imports.

- [x] **Manage the stdin handle in `interactive-script-js/src/handlers.ts`.** Keep the existing map of pending requests and subscriptions and the lazy reader. Before → after the idle transition:

  ```ts
  // Before
  this.rl.close();
  this.rl = undefined;
  // After
  this.rl.close();
  this.rl = undefined;
  process.stdin.unref?.();
  ```

  Call `process.stdin.ref?.()` when creating/reopening the reader, before it can wait for input. Node's stdin type is a union: use a type-safe narrowing/helper for optional `ref`/`unref` (regular-file stdin may not have them), rather than assuming all streams implement them. Only unref when the map is empty; `unsubscribe()` is idempotent and must not close a reader still needed by another request/subscription. Preserve event dispatch and ensure synchronous callbacks that unsubscribe or start another request cannot unref an active reader; delete a completed request before dispatch and recheck the map after callback. Exercise concurrent requests, repeated unsubscribe, and a new request after idle. Handle stdin EOF/close without leaving stale reader state or a referenced handle; do not invent a successful dialog reply. No timers or forced `process.exit` as a lifetime workaround, and do not unref stdout: normal Node shutdown must flush writes.

- [x] **Spelling:** in `interactive-script-js/src/objects/Progress.ts`, move the existing body unchanged to `completeWhenPromise`, and retain a deprecated forwarding alias:

  ```ts
  // Before: conpleteWhenPromise = (promise: Promise<any>, completeText?: UiText) => { ... }
  // After:
  completeWhenPromise = (promise: Promise<any>, completeText?: UiText) => {
      promise.finally(() => {
          this.completed = true;
          if (completeText !== undefined) this.label = completeText;
      });
  };
  /** @deprecated Use completeWhenPromise. */
  conpleteWhenPromise = (promise: Promise<any>, completeText?: UiText) =>
      this.completeWhenPromise(promise, completeText);
  ```

  Preserve the existing return and fulfillment/rejection behavior. Update `documentation/api.md:630`, `interactive-script-js/README.md` (add a concise example and deprecated-alias note), and `demo/components/ui.show.progress.ts:28`. Update `documentation/installation.md` to remove the `pkg.default` workaround for the new build while identifying it as necessary for the currently published 1.0.7; retain the Node warning and runner caveats.

- [x] Remove the forced exit in `demo/index.ts`, preserving visible failures and natural output flushing:

  ```ts
  // Before
  demoMain().finally(() => { process.exit(0); });
  // After
  demoMain().catch((error) => { console.error(error); process.exitCode = 1; });
  ```

  Other demos may retain explicit exits; `features/handle-console.ts` has deliberately active subscriptions and needs explicit cleanup before any future exit removal. US-015 owns stopping host redirection, so do not claim ordinary console output is restored after unsubscribe in this task.

## Concerns

- A CommonJS `require()` now directly returns `ui`, with the old `.default` and named properties retained. Check both forms, identity, destructuring and declarations; the shape gains properties. Node discovers CommonJS named exports statically, while tsc can emit getter-style `Object.defineProperty(exports, "X", { get })` for re-exported bindings. Only if verification of the real tsc output shows native ESM named imports are not detected, use an ESM facade with explicit named exports as a fallback and account for its package resolution and compatibility effects.
- A pending Promise alone does not keep Node alive: the reader's referenced stdin handle does. Conversely other user-created handles can legitimately keep a script alive. On EOF the host cannot supply a response; do not turn an unanswered request into success.
- `unsubscribe()` removes the local callback and releases its hold; the host still redirects console lines until US-015. In lifetime checks use `ui.log` for the final command and do not assert host-side redirection is disabled.
- An old published 1.0.7 consumer using `pkg.default` from native ESM will see `ui.default === ui` with this build, preserving that workaround. Existing `tools/repro/js-console-*.js` use a separate compiled `.jslib` and remain US-015 repros.

## Acceptance Criteria

Claude runs the following on Node 24; no unit-test framework or unit tests. Use an open parent-to-child stdin pipe throughout lifetime checks, timeouts that fail rather than silently pass, and assert exit code, output and ordering. Build prerequisites at the repository root with `npm run compile`; build the library with `npm --prefix interactive-script-js run build`. Install the local package without modifying tracked manifests or lockfiles:

```powershell
npm install --prefix demo --no-save --package-lock=false ./interactive-script-js
npm install --prefix tools/repro --no-save --package-lock=false ./interactive-script-js
```

Both `node_modules/` directories are gitignored. Fixtures import `interactive-script-js` by package name and resolve the locally built installation in `tools/repro/node_modules/`; the demo resolves its own installation. Reinstall after rebuilding if npm copied rather than linked the package. `npm --prefix interactive-script-js pack --dry-run` must list compiled JS and declarations. Do not commit generated files; leave the existing `.jslib` repros untouched.

Add small executable repro fixtures under `tools/repro/`, and one driver `tools/repro/js-lifetime.mjs` using `child_process.spawn` and `assert` to run them with piped stdin/stdout and bounded timeouts. Run it with `node tools/repro/js-lifetime.mjs`. These are runnable repros, not a test framework:

1. `js-lifetime-log.js`: import the package, emit `ui.log` and a large final stdout marker, no exit call; verify exit 0 and every byte received with stdin still open. Run it through `node tools/repro/e2e.js tools/repro/js-lifetime-log.js 5000` too and verify final UI command/marker precedes `script.stop`, exit 0 and no `TIMEOUT`. The existing `e2e.js` prints results but exits 0 on timeout, so inspect output or have the driver assert it.
2. `js-lifetime-dialog.js`: start `ui.dialog.confirm`, verify the child remains alive with no reply, parse its `[>-command-<]` JSON, reply on stdin with the same `commandId`, `command` and result, then assert the answer, final `ui.log`, and natural exit 0. Include one case with two concurrent dialogs and reversed replies, and a second dialog started after the first settles; ensure each keeps the process alive and correlates correctly. Run `REPLY=Yes` through `e2e.js` (PowerShell: `$env:REPLY='Yes'; node tools/repro/e2e.js tools/repro/js-lifetime-dialog.js 5000; Remove-Item Env:REPLY`) to exercise host forwarding.
3. `js-lifetime-subscription.js`: start a console subscription, show it remains alive, inject an event matching its command ID, then unsubscribe via an independently controlled stdin message or a bounded timer. Assert callback delivery, repeated unsubscribe, final `ui.log`, and exit 0; also combine a subscription with a pending dialog so removing one cannot release the other. Do not use `process.exit()` in fixtures. Test stdin EOF separately for no hang/crash or false success.
4. `js-import-require.js`, `js-import-esm.mjs`, and `js-import-ts.ts`: check `ui.log`, all five named values and identity with `ui` properties; require checks both `require(...)` and `.default`. Run `node tools/repro/js-import-require.js`, `node tools/repro/js-import-esm.mjs`, and `node tools/repro/js-import-ts.ts`. Compile the TS fixture with the repository's installed TypeScript to CommonJS twice, once with `esModuleInterop` true and once false, and run each output. For example, from the repository root:

   ```powershell
   node node_modules/typescript/bin/tsc tools/repro/js-import-ts.ts --target ES2020 --module commonjs --moduleResolution node --esModuleInterop true --skipLibCheck --outDir tools/repro/node_modules/.us012-interop/true
   node tools/repro/node_modules/.us012-interop/true/js-import-ts.js
   node node_modules/typescript/bin/tsc tools/repro/js-import-ts.ts --target ES2020 --module commonjs --moduleResolution node --esModuleInterop false --skipLibCheck --outDir tools/repro/node_modules/.us012-interop/false
   node tools/repro/node_modules/.us012-interop/false/js-import-ts.js
   ```

   The scratch output is gitignored and resolves the installed package from `tools/repro/node_modules`. This checks the CommonJS code emitted for both ts-node interop settings without installing ts-node. Include both progress spellings in the TS fixture; exercise both on fulfilled promises and compare completed/label command updates.

For the isolated UI check, ensure Node 24 is first on PATH and **neither a project-local nor PATH ts-node is discoverable by the extension**; merely running `node demo/index.ts` does not prove the extension selected Node. Use a temporary PATH containing Node and required OS commands, and temporarily move any discovered local ts-node out of the search path, restoring it afterward. Check the launched process command line or debugger/log evidence to confirm plain Node, not ts-node. In PowerShell:

```powershell
$env:DEV_INSTANCE='epic3'; $env:DEV_CDP_PORT='9393'; $env:DEV_INSPECT_PORT='9394'
node tools/dev-instance/index.mjs start
# Open demo/index.ts and run Interactive Script; complete each dialog.
node tools/dev-instance/index.mjs logs
node tools/dev-instance/index.mjs stop
```

The locally installed `demo/node_modules/interactive-script-js` must resolve the built package. Confirm all demo output including the final text appears, dialogs wait for and return answers, and the script ends with exit code 0 without Stop or `process.exit`. The Node typeless-package warning may still appear. Also run a pending-dialog fixture in the instance and confirm it stays running until answered. Stop the instance even on failure. Record the commands and observations in the task when implementing.

## Files Changed

Planned implementation: `interactive-script-js/index.ts`, `interactive-script-js/src/handlers.ts`, `interactive-script-js/src/objects/Progress.ts`, `interactive-script-js/README.md`, `documentation/api.md`, `documentation/installation.md`, `demo/index.ts`, `demo/components/ui.show.progress.ts`, and new `tools/repro/js-lifetime-*.js`, `tools/repro/js-lifetime.mjs`, `tools/repro/js-import-require.js`, `tools/repro/js-import-esm.mjs` and `tools/repro/js-import-ts.ts`. Update this task's checklist and verification notes during implementation.

## Implementation notes

- Added the CommonJS export shape, stdin ref/unref lifecycle handling including EOF cleanup, and the correctly spelled progress method with the deprecated alias. Updated the demo, library README and requested API/installation text.
- Added import fixtures and a bounded child-process driver covering natural log-only exit, concurrent and sequential dialogs, subscription plus dialog lifetime, and EOF without a false reply.
- Not run here: builds, the repro driver, e2e forwarding, TypeScript compilation/import checks, package dry-run, or isolated VS Code checks. The implementation environment cannot start Node/npm/tsc; run the Acceptance Criteria checks with Claude as planned.
- `git diff --check` passed. The remaining verification commands are `npm run compile`, `npm --prefix interactive-script-js run build`, the two local-package installs, `node tools/repro/js-lifetime.mjs`, the listed import/e2e commands, both TypeScript compiler invocations, `npm --prefix interactive-script-js pack --dry-run`, and the `DEV_INSTANCE=epic3` UI run; no runtime observations are available yet.

## Verification (Claude, 2026-12-05)

- Build: `npx tsc -p interactive-script-js`; the emitted `index.js` keeps the getter-style named exports and ends with
  `module.exports = Object.assign(ui, …)`. `npm pack --dry-run` lists the compiled JS and declarations. The ESM
  facade fallback was not needed.
- Imports (library installed `--no-save` into `tools/repro` and `demo`): `node tools/repro/js-import-require.js`,
  `js-import-esm.mjs` (native ESM default and all five named values identical to `ui.*`), `js-import-ts.ts` (plain
  Node type stripping) and the tsc CommonJS output with `esModuleInterop` true and false all pass.
- Lifetime: `node tools/repro/js-lifetime.mjs` passes (log-only exit with a 256 KB final write intact, two concurrent
  dialogs answered in reverse order, a dialog after the idle transition, subscription plus pending dialog, stdin EOF
  without a false answer). The driver as written matched any command line when waiting for the third dialog and so
  answered the `log.log` line; Claude fixed it to match by command name (`isCommand`).
- Host: `node tools/repro/e2e.js tools/repro/js-lifetime-log.js` and `REPLY=Yes … js-lifetime-dialog.js` end with
  `exit code 0` and no timeout. Before the fix the dialog script never exited (confirmed with the old compiled library).
- Test instance (`DEV_INSTANCE=epic3`): `demo/index.ts` run with Run Script, no ts-node anywhere on PATH or in
  `node_modules` (so plain Node 24.18), every dialog answered through the webview; the panel shows the final demo line
  and `[ index.ts ] exit code 0` without Stop or `process.exit`.
- Old libraries: `tools/repro/compat/compat-*.{js,py,ps1}` (npm/PyPI 1.0.7, PowerShell 1.0.1) still end with exit 0.

No change: `interactive-script-js/package.json`, `interactive-script-js/tsconfig.json` and build script, `shared/`, extension host/launcher and webview, Python and PowerShell libraries, other demos, existing `.jslib` and E12 repros, package versions, tracked lockfiles, and protocol. Host console unsubscription and callback recursion remain US-015.
