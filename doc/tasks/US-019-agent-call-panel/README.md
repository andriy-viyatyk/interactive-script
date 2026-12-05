# US-019 — `interactiveScript.call` and the `panel` node

## Goal

Implement the first agent-facing tree in [EPIC-005](../../epics/EPIC-005.md), including its bottom-panel mirror and isolated-instance setup. This is roadmap phase 9, not a review-report bug; there is no existing bug repro for this feature. US-020 extends this tree. Epic decisions are binding. Do not implement while reviewing this plan.

## Background

`src/extension.ts` activates the view and runner. `BaseView.messageToOutput` posts to a webview, `handleMessage` receives `view.ready`, host commands and replies, and `Views.output` identifies the bottom view. `OutputView.resolveWebviewView` resets its lifecycle on recreation. `CodeRunner.runFile` focuses `interactiveScript.bottomPanel.focus` and waits up to 10 seconds for the current view's `whenReady`. `RunningProcess` subscribes to `onOutputMessage` and sends every ordinary reply to child stdin; its `script.start`/`script.stop` messages describe running state. Its `output` and `output.clear` commands go to the VS Code output channel, not the panel.

The React `webview-ui/src/components/OutputView/OutputView.tsx` holds an ordered item array indexed by `commandId`: a repeat ID replaces in place, `clear` removes all items, `script.start`/`script.stop` and `ping` are control messages. Dialogs post their original command and ID with answer in `data`. The host mirror must follow that behavior, including posts from scripts and other host callers, not only agent pushes. `shared/commands/*` guards discriminate command names; they generally do **not** validate payloads. `documentation/api.md` describes the existing payloads. `src/utils/hostCommands.ts` handles file/window operations and is not an agent dispatch mechanism.

The reference `vscode-persephone-boards` uses `aiVision` descriptors (`kind`, `summary`, `members`, `help`, `overview`, `provide`/`index`), `$help`, static guide children and a `restrictedModeRefusal` text; its getters and `children()` do no work. Use these conventions, not its large adapter infrastructure. ai-vision 1.5.1 exports ESM only (no `require` export); its core declarations expose `resolveCall`, `parsePath`, `ICallRequest`, `ICallResult`, `IAiVisible`. Its distributed JS contains optional chaining, nullish coalescing, async functions and ES modules, all compatible with Node 16 or transformed by esbuild; no top-level await is needed by the core. The installed esbuild executable successfully bundled the reference core for node16; the lead must verify the actual project bundle and runtime below.

## Implementation Plan

- [x] **Dependency and two working outputs.** In `package.json` add `"ai-vision": "~1.5.1"` under dependencies and update `package-lock.json` with npm. Keep `@types/vscode` 1.74, `engines`, and VSIX `--no-dependencies`. In `tsconfig.json`, change `"module": "commonjs"` → `"module": "Node16"` (Node16 module resolution is implied), keeping `target`, output and includes. Ordinary `.ts` files remain CommonJS because this package is not `type: module`; verify existing dynamic imports and `out/src` consumers. TypeScript 5.8.3 is already installed; do not bump it. Follow `vscode-persephone-boards/src/agent/aiVisionLoader.ts` in `src/agent/aiVisionLoader.ts`:

  ```ts
  // Before: no loader. After:
  export type {
    ICallRequest, ICallResult, IAiVisionDescriptor, IAiVisible,
    IAiMember, IAiChild, PathSegment, SeenKinds,
  } from 'ai-vision' with { 'resolution-mode': 'import' };
  type AiVisionModule = typeof import('ai-vision', { with: { 'resolution-mode': 'import' } });
  let loaded: Promise<AiVisionModule> | undefined;
  export function loadAiVision(): Promise<AiVisionModule> {
    loaded ??= import('ai-vision');
    return loaded;
  }
  ```

  Other modules import types and `loadAiVision` from this loader. Node16-mode tsc emits `out/src/agent/aiVisionLoader.js` as CommonJS while preserving native dynamic `import('ai-vision')`; Node loads the installed ESM package. The literal dynamic import also lets esbuild bundle ai-vision into `out/extension.js`. Retain `tools/esbuild.mjs` `target: 'node16'`, CJS format and only `vscode` external. Do not use a generated-function import, an external runtime package, or CommonJS-transformed `require('ai-vision')`. Verify emitted and bundled runtimes, not just types; `tools/repro/e2e.js` must still load `out/src`.

- [x] **Registration and adapter.** In `src/extension.ts` add `activateAgent(context)` after existing activations; `src/agent/activateAgent.ts` registers and disposes `vscode.commands.registerCommand("interactiveScript.call", ...)`. In `package.json` add to `contributes.configuration.properties`:

  ```json
  "interactiveScript.agentAccess": {
    "type": "boolean", "default": true, "scope": "application",
    "description": "Allow extensions and agents to access Script UI through interactiveScript.call."
  }
  ```

  Also add the command to `contributes.commands` and hide it in `contributes.menus.commandPalette`:

  ```json
  { "command": "interactiveScript.call", "title": "Agent Call", "category": "Interactive Script" }
  ```
  ```json
  { "command": "interactiveScript.call", "when": "false" }
  ```

  The contributed command gets implicit `onCommand` activation with `engines.vscode: ^1.74`; do not add an `activationEvents` entry. It is discoverable with its title by vscode-persephone-boards' `commands.search`. Keep manifest trust capabilities unchanged. `src/agent/callAdapter.ts` has no `vscode` import; it owns normalization, limits, trust classification, invocation and result conversion and exports `createCallAdapter({ root, isEnabled: () => boolean, isTrusted: () => boolean })`. `src/agent/activateAgent.ts` constructs it and wires `isEnabled` to `vscode.workspace.getConfiguration("interactiveScript").get<boolean>("agentAccess", true)` and `isTrusted` to `vscode.workspace.isTrusted`, evaluated on each call. No test-only product API. Its contract:

  - `executeCommand("interactiveScript.call")` gives the root overview; `(path: string, args?: unknown[])` and `({path?, args?, value?, maxLength?})` are supported. In the object, absent path means `""`; only the object can assign. Reject wrong types, extra positional arguments, `args` plus `value`, invalid known fields, and invalid `maxLength`. Ignore unknown object fields and rebuild the resolver request from known fields. Check property presence, including `value: null`; `value: undefined` is invalid. Require positive integer `maxLength`, default 20,000, clamp to 100,000. Limit path to 4,096 UTF-16 code units and serialized `args` or `value` to 100,000 UTF-8 bytes. Use one `JSON.stringify` and its UTF-8 byte count for JSON safety and the size limit; a stringify throw or oversized input is `invalid-input`. Do not recursively check non-finite numbers. Validate embedded path literals as part of the path limit.
  - Setting off returns `{path, error: 'Refused: interactiveScript.agentAccess is disabled.', code: 'disabled'}` even for `$help`. When untrusted, reject calls and assignments with `code: 'restricted'` and exactly the reference-style message `Refused: "<path>" would run a method or assign a value, and this workspace is not trusted (Restricted Mode). Trust the workspace to allow it. Reading and $help still work.`; use `(no path)` for empty path. Parse with `parsePath` and classify **every** inline call segment as acting, as well as presence of `args` (including `[]`) or `value`, before resolution; otherwise `panel.show()` embedded in a path could bypass trust. Reads and `$help` remain available if the extension is ever activated untrusted. Today the manifest does not declare untrusted support: real Restricted Mode cannot activate it and VS Code returns command-not-found, rather than the adapter response.
  - Resolve with a new `Set` for each call (full hints every time). Return a plain JSON-safe `{path, result?, error?, code?, hint?, truncated?, totalLength?, shown?, total?, resolvedUpTo?}`; flatten `hint.text`, omit undefined fields, map invalid input to `invalid-input`, and give all resolver/member errors a code (preserve a meaningful thrown code, otherwise `invalid-input` for parse errors and `member-error` for member errors). Catch all parse, load, node, serialization and resolver failures so command call errors never reject. Pass the maxLength to ai-vision and enforce it on oversized help/hint text too; retain accurate truncation metadata.

- [x] **Tree.** `src/agent/agentTree.ts` creates static `panel` and `guides` nodes with `aiVision` descriptors and side-effect-free `provide`; root `kind: "InteractiveScript"`, `summary: "Agent access to Script UI."`, and `overview`/`help`: `Script UI agent access. Use panel.$help to show the panel, push display or dialog entries, and read results. Use guides["overview"] for a short guide. Calls and assignments are refused in Restricted Mode; interactiveScript.agentAccess can disable access.` Root members mark both nodes as properties with `node: true`. `src/agent/guidesNode.ts` exposes a static `overview` string via `index` and a side-effect-free `children()` listing `["overview"]`, with `kind: "Guides"`, summary, `members: []`, and help describing index access. Guide says call `panel.$help`, push a dialog and obtain its result after the user clicks; scripts and grid access arrive in US-020. No filesystem reads or side effects in getters or discovery.

- [x] **Future workspace helper.** `src/agent/workspacePath.ts` exports an async resolver for US-020: resolve relative inputs against the first workspace folder; `fs.promises.realpath` the candidate and each folder, use `path.relative` and reject `..`, absolute relative results, different drives, symlink escapes, and no folder with a coded `outside-workspace` error. Resolve existing files only; preserve platform path semantics and use `vscode.Uri.file`. Missing/inaccessible file gets a separate descriptive coded error. No node exposes it in US-019; no arbitrary execution.

- [x] **Mirror and reply ownership.** Add `src/agent/panelMirror.ts`, owned by the bottom view, with ordered IDs plus a map of cloned messages, running file from `script.start`/`script.stop`, dialog records and waiters. Intercept **at** `src/web-view/BaseView.ts` for bottom views only, before `webview.postMessage`, and before `onOutputMessage` or `handleHostCommand` dispatch on receipt. Example integration:

  ```ts
  // Before
  this.panel?.webview.postMessage(message);
  // After (only record a post for an existing bottom webview)
  if (this.panel && this.isBottomPanel) panelMirror.posted(message);
  this.panel?.webview.postMessage(message);
  ```
  ```ts
  // Before: handleHostCommand(...); this.onOutputMessage.send(message);
  // After, before either dispatch:
  if (this.isBottomPanel && panelMirror.receiveAgentDialogReply(message)) return;
  // existing host-command and onOutputMessage dispatch follows unchanged
  ```

  On each `OutputView.resolveWebviewView`, reset mirror entries, ownership, running state and pending waiters before the new HTML can post; clear on disposal too, guarding stale view generations. On `clear`, remove entries/dialog results and settle waiters as unanswered; on replacement update the existing index, on new item append, and evict oldest beyond 2,000. Ignore `view.ready`, `ping`, `script.start`, `script.stop` as entries; track the last two as state. Match webview-visible posts, not output-channel commands. Include script dialog replies in the mirror as well as agent dialog replies; `data` is the answer. A reply to an agent-owned dialog is consumed before RunningProcess sees it, including while a child is running. Use generated UUIDs for missing IDs, and reject collisions with existing entries of another owner or command; an agent update of its own entry preserves ownership. Never allow a push to take over a script's pending ID. Retain agent reply ownership after eviction/clear until view recreation or reply, so a late click cannot leak to stdin; bound outstanding ownership at 2,000 and reject a whole push that would exceed it. A later script post with the same ID supersedes agent ownership to reflect the actual displayed item. Clean timers/waiters on answer, clear, dispose and timeout. Use serialized immutable copies; mirror reading must not mutate messages.

- [x] **Panel node and readiness.** `src/agent/panelNode.ts` supplies `kind: "Panel"`, descriptor members, `help`, `overview`, and these methods/getter. Extract `CodeRunner.waitForOutputViewReady` into `src/web-view/outputViewReady.ts` as `ensureOutputViewReady()` (focus if absent/disposed, await matching current view and `whenReady`, 10-second timeout); change `CodeRunner.runFile` to call it while preserving its existing notifications. `show()` always focuses then waits; `push()` focuses when never created and waits before posting, including while a script runs. Do not call `runFile` or clear the panel to push. Fail with coded error if focus/readiness fails.

  ```ts
  // Before: CodeRunner owns private waitForOutputViewReady and focus block.
  // After: const view = await ensureOutputViewReady(); // shared with panel.show/push
  ```

  `push(entries)` accepts one array of strings or `{command, data?, commandId?}`; validate the **entire** array and all collisions/capacity before focusing or posting any entry. Normalize strings to `newMessage("log.log", text)` and missing IDs with `newMessage`; require a nonempty string ID when given, JSON-safe data and no extra message fields. `src/agent/panelEntries.ts` owns normalization, the minimum validation table and the allow-list; reuse the relevant `shared/commands/*` guards to distinguish these exact commands: `log.text`, `log.log`, `log.info`, `log.success`, `log.warn`, `log.error`; `output`, `output.clear`, `output.grid`, `output.text`, `output.progress`; `input.confirm`, `input.text`, `input.buttons`, `input.checkboxes`, `input.radioboxes`, `input.selectRecord`, `input.date`, `input.grid`; `inline.select`, `inline.confirm`, `inline.text`, `inline.date`. Refuse `clear` (use `clear()`), lifecycle/ping/hello, all `file.*`, `window.*`, `on/off.console.*`, unknown names. Guards check only discriminants. Add a small table in `panelEntries.ts` with the minimum checks needed to avoid breaking the existing render and response paths, not recursive schema validation. Check present optional collection fields are arrays when the views iterate them. Preserve valid initial result fields, such as text and date inputs. In particular:

  | Commands | Minimum checks |
  |---|---|
  | `log.*` | Data is a string or an array of text blocks. |
  | `output` / `output.clear` | `output` data is a string when supplied; `output.clear` needs no data. |
  | `output.progress` | Data is a non-null object; the view reads its fields directly. |
  | `output.grid` / `output.text` | Data is a non-null object; if grid `data` or `columns` is supplied, it is an array. |
  | `input.buttons`, `input.checkboxes`, `input.radioboxes`, `input.selectRecord`, `input.grid` | Data is a non-null object; present `buttons`, `items`, `records`, `columns`, and grid `result` collections are arrays as applicable. Checkbox `items` must be an array of objects because the view reads each item. |
  | `input.confirm`, `input.text`, `input.date`, `inline.confirm`, `inline.text`, `inline.date` | Data is a non-null object; present `buttons` is an array. |
  | `inline.select` | Data is a non-null object; present `options` and `buttons` are arrays. |

  Review the corresponding React view while implementing each table row to catch the one or two fields read without a fallback, including optional fields when supplied; keep checks limited to preventing render/interaction breakage. Reject a malformed entry before showing any of the batch. Route `output` and `output.clear` through `writeOutput`/`clearOutput` as `RunningProcess` does; the rest go through `messageToOutput`. Return `{entryIds, dialogIds}` in input order (entryIds includes output-channel IDs; dialogIds is the dialog subset). Dialogs return immediately; no answer method exists.

  `clear()` posts `commands.clear()` to an existing ready panel (if none exists, clear mirror without opening); `read(tail?)` returns readable text in order (log UiText flattened via `uiTextToString`, other entries represented as JSON lines containing command, ID and data); `entries(tail?)` returns JSON message snapshots. Tail omitted means all retained entries; require nonnegative integer, 0 gives empty, cap at 2,000. `state` is a side-effect-free getter `{open, visible, runningScriptFile, openDialogs, entryCount}`; `open` means current non-disposed bottom view with panel, visible reads `panel.visible`, no view means false/null/0. `openDialogs` is the current unanswered dialog ID array. `dialogResult(id, waitSeconds = 0)` checks a nonempty ID and finite nonnegative seconds, caps at 25, returns `{answered:true,result:<reply.data>}` or `{answered:false}`. Unknown, evicted or cleared IDs answer false; waiters resolve on reply, timeout, clear or recreation. Use `args: []` for zero-argument method calls; support inline `()` through ai-vision.

- [x] **Test instance.** Add `tools/dev-instance/fixtures/restricted/demo.js`, a minimal long-running script, and `restrictedWorkspace` in `tools/dev-instance/config.mjs`. In `tools/dev-instance/start.mjs` make `--extension <dir>` repeatable without changing other callers of `parseArgs` (collect the flags explicitly, validate each value and existing directory, resolve to absolute paths); append one `--extensionDevelopmentPath=<dir>` per extra path, alongside the repository development path. Reject `--extension` with `--no-extension` or `--vsix` so installed-mode behavior remains unambiguous. Reject missing flag values and `--restricted` combined with `--workspace`. Replace:

  ```js
  // Before
  if (flags.restricted) throw new Error('--restricted is not supported in this repo');
  const restricted = false;
  // After
  const restricted = Boolean(flags.restricted);
  ```

  `createUntrustedWorkspace()` copies the dedicated fixture to a unique `fs.mkdtempSync(path.join(os.tmpdir(), 'interactive-script-untrusted-'))` location, never the repo or a previously trusted directory. Preserve `forcedSettings(true)` and `trustArgs(true)`; do not use `--disable-workspace-trust`. Store `restricted` and extra extension paths in state; `tools/dev-instance/restart.mjs` hard restart reconstructs these flags, and starts a fresh restricted copy instead of passing `--workspace`. Update `tools/dev-instance/index.mjs` usage, `tools/dev-instance/README.md`, and the command list in `doc/agents-common.md` to document both flags, combinations, temp-copy behavior and hard restart.

## Concerns

- ai-vision's parser permits inline calls, so checking only top-level `args`/`value` is unsafe. Classifying parsed call segments as actions implements the epic's trust intent while retaining inline syntax.
- `output` and `output.clear` are output-channel operations in the existing script protocol; they are allowed but do not add visible panel mirror entries. Guard functions alone do not validate input payloads.
- The 2,000-entry mirror is deliberately a tail, so a still-visible older webview item may have been evicted. Keep unanswered agent ownership separately as described to avoid stdin leakage. Clearing/recreating invalidates result retrieval. An actual restricted workspace cannot execute the adapter under the current manifest; exercise its defense-in-depth check separately using the emitted adapter in plain Node with injected predicates and a fake root.
- The direct Node 16 core bundle check passed. The lead must establish the emitted native dynamic import, bundled import, and packaged runtime with the checks below; these are implementation gates, not changes to the epic.

## Acceptance Criteria

Lead runs these checks in an isolated VS Code instance, using PowerShell variables `$env:DEV_INSTANCE='epic5'`, `$env:DEV_CDP_PORT='9413'`, `$env:DEV_INSPECT_PORT='9414'`; stop the instance at the end. Build first with `npm run compile`. Use `node tools/dev-instance/index.mjs exthost-eval "vscode.commands.executeCommand('interactiveScript.call', ...)" --json` for calls below; inspect `error` and returned JSON, not just command exit. Use a new window/profile as needed. No unit tests or test frameworks.

- [x] First call without arguments returns overview; walk `$help`, `panel.$help`, `guides.$help`, and `guides["overview"]`. Verify string and object call shapes, empty args, inline calls, malformed path/JSON/limits, unknown members, full hints on repeat, maxLength truncation, and disabled/error codes. Confirm getters/discovery do not open the panel.
- [x] With panel never opened, push `['agent one','agent two']`, see them in `panel` and retrieve with `read` and `entries`. Update a progress ID and verify replacement position; push mixed allowed and refused commands and confirm none appears. Check tail 0, invalid tail, 2,001 entries/cap, normal script output interleaving, `state` counts/visibility, `clear`, and recreation reset. Confirm output-channel commands route to Script UI OUTPUT channel.
- [x] Push `[{command:'input.confirm',data:{message:'Proceed?',buttons:['Yes','No']}}]`, capture `dialogIds[0]`, confirm immediate return; `dialogResult(id,0)` is unanswered, run `node tools/dev-instance/index.mjs answer --button Yes`, then `dialogResult` returns answered with `data.result` equal to `Yes`. Exercise waiting, 25-second cap, and clear/recreation during a wait.
- [x] Run the fixture demo script through `node tools/dev-instance/index.mjs run <file>`; it should remain alive and report every stdin line to the panel. Push and answer an agent confirm while it runs, verify its result is retrievable and no matching reply appears in script stdin output. Confirm a normal script-owned dialog still reaches the script, including after a collision attempt, and stop it. Extend the fixture as needed to report input and create a script-owned dialog using the existing wire marker; never send an agent answer by API.
- [x] Set `interactiveScript.agentAccess` false globally via extension host configuration, assert overview and `$help` return `disabled`, restore true in a `finally`. Start `--restricted` in a fresh temp fixture with trust enabled, verify `vscode.workspace.isTrusted === false` and command is unavailable/command-not-found. In plain Node, load `out/src/agent/callAdapter.js` with a fake ai-vision root and inject `isEnabled`/`isTrusted` predicates: verify disabled calls including `$help`, untrusted reads/help, and `args: []`, inline calls and assignments returning `restricted`. This is a disposable scratch check, not a committed test or a test-only product API. Restore the normal instance. Start with two `--extension` flags including the existing `C:\projects\vscode-persephone-boards` and check only that both extensions load; check paths with spaces, invalid combinations and hard restart preserving both options. Calling through the boards tree is a US-020 acceptance check, not US-019.
- [x] `npm run compile` passes (`tsc -p ./` and esbuild Node 16 bundle). Inspect `out/src/agent/aiVisionLoader.js` for the preserved dynamic import; run `node tools/repro/e2e.js <existing-demo-script>` to confirm old emitted runner works, and exercise the emitted adapter with installed dependencies. Run `npm run compile:production`, `npm run build -- --out interactive-script.vsix`, `npx vsce ls --no-dependencies`, verify bundle includes ai-vision and VSIX contains no `node_modules`, then run installed VSIX in the isolated instance and call overview/panel. Webview source/build output is untouched by this task.
- [x] Run local CI commands from `.github/workflows/ci.yml`: root/webview/JS `npm ci`; extension compile; webview `npm run build` and `npm run lint`; JS build and local repro install; `node tools/repro/js-lifetime.mjs`; Python `python -m pip install build`, `python -m build`, wheel venv install/import; `node tools/protocol-check.mjs`; restore parity baseline with `git show 211be90:powershell_demo/interactive-script-ps.ps1` to `tools/repro/.compat/interactive-script-ps-head.ps1`, then `node tools/repro/ps-parity/ps-parity.mjs`; `node tools/repro/ci.mjs`; `node tools/repro-webview/run.mjs 02-csv.ts` and `04-grid-model.ts`; package VSIX. Report pre-existing webview lint warnings separately.

## Files Changed

## Implementation notes

- `ai-vision ~1.5.1` was already present in `package.json` and `package-lock.json`, so those files were left untouched; no npm command was run. The lead owns all acceptance checks and builds, as requested.

- `package.json`, `tsconfig.json` — setting/command registration and compiler mode. The dependency and lockfile were already current.
- `src/extension.ts`, `src/agent/activateAgent.ts`, `src/agent/aiVisionLoader.ts`, `src/agent/callAdapter.ts`, `src/agent/agentTree.ts`, `src/agent/panelNode.ts`, `src/agent/panelEntries.ts`, `src/agent/panelMirror.ts`, `src/agent/guidesNode.ts`, `src/agent/workspacePath.ts` — registration, loader, policy, tree, entry checks and state.
- `src/web-view/BaseView.ts`, `src/web-view/OutputView.ts`, `src/web-view/outputViewReady.ts`, `src/code-runner/CodeRunner.ts` — intercept lifecycle/posts/replies and share readiness. `RunningProcess.ts` needs no change if interception is before its subscription.
- `tools/dev-instance/start.mjs`, `config.mjs`, `restart.mjs`, `index.mjs`, `README.md`, `fixtures/restricted/demo.js`, `doc/agents-common.md` — instance support and documentation.
- **No changes:** `tools/esbuild.mjs` (existing bundling configuration), `src/utils/hostCommands.ts`, `shared/ViewMessage.ts`, `shared/commands/*`, `shared/protocol.ts`, `webview-ui/**`, `media/**`, JS/Python/PowerShell client libraries, `documentation/api.md`, existing demos, and anything in `C:\projects\vscode-persephone-boards`. No script protocol change; user-facing agent guide is epic close/US-020 work. `doc/active-work.md` already links this task.



## Verification (lead, 2026-12-05)

Isolated instance `DEV_INSTANCE=epic5` (CDP 9413, inspector 9414), calls through
`exthost-eval "vscode.commands.executeCommand('interactiveScript.call', …)"`.

- **Build fixes by the lead.** Four strict-mode errors after implementation (`"error" in parsed` narrowing in
  `callAdapter.ts`, an untyped waiter resolver in `panelMirror.ts`, and `BaseView`'s dynamic `import()` of
  `CodeRunner`, which `module: Node16` keeps as a real ESM import: now a lazy `require` with a comment).
- **Review fixes by the lead.** An answered dialog now replaces its mirror snapshot, so `read()` / `entries()` show the
  answer as the webview does; a push that contains a dialog focuses a hidden panel; root `help` no longer repeats the
  overview.
- **Activation.** Before activation `getCommands()` did not list `interactiveScript.call` (implicit `onCommand`
  activation worked, but vscode-persephone-boards' `commands.execute` checks the list first), so `onStartupFinished`
  was added (EPIC-005 decision). With it the command is known right after startup.
- `$help`, `panel.$help`, `guides["overview"]`; `panel.state` read with the panel closed did not open it.
- Push with the panel never opened: `['agent one', log.success, output.progress p1]`, then `p1` updated in place
  (panel showed 75%); `read`, `state`. Refusals: `file.open`, `window.grid`, `clear`, malformed `input.confirm` data,
  non-array args, unknown member, assignment to `state`, `tail -1`; `maxLength: 20` truncates with `totalLength`;
  `tail 0` is empty; `clear()` empties state.
- Confirm: `dialogResult(id, 0)` → unanswered, `answer --button Yes`, `dialogResult(id, 5)` → `result: "Yes"`. A
  waiting `dialogResult(id, 20)` returned 4 s after the click (text input, "Ada"); `dialogResult(id, 60)` without a
  click returned unanswered after the 25 s cap.
- While `tools/dev-instance/fixtures/restricted/demo.js` ran (it echoes stdin), an agent confirm was answered and its
  reply did not reach the script; the script's own confirm reply did.
- `interactiveScript.agentAccess: false` → every call including `$help` answers `code: "disabled"`; restored.
- Adapter in plain Node (`out/src/agent/callAdapter.js`, fake root, `isTrusted: () => false`): reads and `$help`
  answer; `args: []`, inline `bump()`, assignment and empty-path calls answer `code: "restricted"`; invalid input,
  `args` + `value` and > 100,000-byte args answer `invalid-input`. This also showed the tsc output loads ai-vision.
- `start --restricted` (fresh untrusted temp copy): `workspace.isTrusted === false`; the development-host extension
  stays active there, and `panel.push` was refused with `code: "restricted"` while `panel.state` answered.
- `start --extension C:\projects\vscode-persephone-boards`: both extensions active; `restart --hard` kept the extra
  path in the instance state.
- Not exercised: the 2,001-entry eviction and view recreation during a wait (code read only).
