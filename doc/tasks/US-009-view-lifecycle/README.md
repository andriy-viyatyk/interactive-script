# US-009: `BaseView` lifecycle, run before the panel exists, one command-handler map

## Goal

Make the Script UI view reusable after hide/show, make Run Script work before the view has ever been opened, run the
current saved editor content, and route the commands shared by scripts and webviews through one extension-host
handler map. This is [EPIC-002](../../epics/EPIC-002.md), refactoring D, and addresses bugs 7, 8a, 8b and 19 plus
§2 D of [the extension and libraries review](../../reviews/extension-and-libs.md#2-refactoring-proposals). The
behavioral repros are `tools/repro/view-toggle.js`, `tools/repro/state.js`, `tools/repro/raw-confirm.js` and
`tools/repro/hello.js`; `tools/repro/exthost.mjs` and `tools/repro/vs.mjs` drive and inspect the VS Code instance.

## Background

`OutputView` is registered once as the provider for `interactiveScript.bottomPanel`. VS Code calls
`resolveWebviewView` again after the user hides and reopens it. That method replaces `panel` and recreates the HTML,
but `BaseView.disposed` remains true and `whenReady` remains the already-settled promise from the first resolution.
The first panel's dispose callback disposes its local message/dispose subscriptions and emits `onDispose`. A
`RunningProcess` subscribed to that event clears its view and disposes itself, which is the desired behavior for a
process bound to a panel that was closed. `Views.setupView`, however, subscribes to `onDispose` each time the panel is
created; those listeners accumulate. After disposal removes the view from `Views.views` and clears `Views.output`, a
later resolution must register that same view again and make it the live output view.

`BaseView` and `GridView` implement methods as arrow-function instance fields. `GridView.handleMessage` tries to call
`BaseView.prototype.handleMessage`, but that property does not exist for an instance field, so the grid view drops
`view.ready`. The grid webview sends `view.ready` when its component mounts; the output webview does the same. Its
`script.start` message is sent by the separate output panel's Run button. `BaseView.handleMessage` owns those two
webview-only commands. `RunningProcess.handleCommand` owns script-only `on.console*` and `output.*` commands.

The host currently duplicates handling for `window.grid`, `window.text`, `file.open`, `file.save` and
`file.openFolder` in `BaseView.handleMessage` and `RunningProcess.handleCommand`. `file.exists` is handled only for
webview-originated messages. The webview's file-open component sends it; the Python command allowlist includes the
command string, but the JS, Python and PowerShell libraries have no API that currently emits it. Add it to shared
dispatch in both directions so an existing or future script sender receives a response. No client-library behavior
needs to change.

For Run Script, `CodeRunner.runFile` currently does nothing if `Views.output` is undefined, and it does not save a
dirty editor before spawning the file from disk. The epic decides that both Run Script and Run Script Separate save
the active document first; an untitled document remains un-runnable, and a failed or cancelled save prevents the run.
When no live view exists (including a view whose lifecycle is disposed), the epic decides that `runFile` executes
`interactiveScript.bottomPanel.focus`, waits for `whenReady`, and reports a timeout.

US-008 precedes this task and owns moving launch/spawn/kill behavior out of `RunningProcess.run` into
`src/code-runner/processLaunch.ts`. Its plan also leaves `CodeRunner.ts` unchanged for launch-error handling. This
task changes `CodeRunner.ts` for view acquisition and save-before-run, and changes `RunningProcess` only for
host-command dispatch and its view subscriptions; it does not plan edits to `run()` or its spawn logic. US-010
follows and owns grid echo handling; US-011 follows and owns CSP changes in `createPanelHtml`.

## Implementation Plan

- [x] **`src/web-view/BaseView.ts`, `src/web-view/OutputView.ts`, `src/web-view/GridView.ts`: convert instance-field
  methods to prototype methods and preserve `this` at callback boundaries.** Convert the arrow-function methods in
  `BaseView` and `Views`, and the arrow-function methods in both subclasses, to normal method declarations. Keep
  state fields such as `panel`, `onDispose`, and `whenReady` as fields. Audit every override and every call site. In
  particular, pass a bound `handleMessage` to `onDidReceiveMessage`, bind any prototype method passed directly to a
  VS Code event or `Subscription.subscribe`, and bind the output provider's `resolveWebviewView` when registering
  it if the provider API receives a detached method. Calls made as `this.method()` or `view.method()` already retain
  their receiver. Ensure the `GridView` custom-editor provider calls its method with the `GridView` as receiver.

  ```ts
  // Before: BaseView.handleMessage is an instance field, so the prototype lookup is undefined.
  handleMessage = async (message: ViewMessage<any>) => { /* dispatch */ };
  // GridView
  BaseView.prototype.handleMessage?.call(this, message);

  // After: BaseView.handleMessage and GridView.handleMessage are prototype methods.
  async handleMessage(message: ViewMessage<any>) { /* dispatch */ }
  // GridView
  override async handleMessage(message: ViewMessage<any>) {
      if (isGridEditorCommand(message)) { /* grid-only handling */ return; }
      await super.handleMessage(message);
  }
  // Callback boundary
  webview.onDidReceiveMessage(this.handleMessage.bind(this));
  ```

- [x] **`src/web-view/BaseView.ts` and `src/web-view/OutputView.ts`: reset and re-register the view per resolution.**
  Add one lifecycle-reset method called at the start of every `OutputView.resolveWebviewView`: set `disposed` to
  `false`, replace `whenReady` and its `onReady` resolver with a fresh promise, and set the new panel before building
  its HTML. Make `panelCreated` create a fresh set of message and dispose subscriptions for that panel. Dispose and
  clear those subscriptions on panel disposal before emitting the view's disposal event. Keep the long-lived
  `onDispose` event subscription separate from panel-scoped VS Code disposables. Make `Views.setupView` install its
  `onDispose` listener only once per view (for example, keep the subscription in a `WeakMap`); a disposal removes
  the view and clears `Views.output`, while each later `onPanel` event registers it again and sets `Views.output`
  when it is the bottom-panel view. The old `RunningProcess` remains attached to the prior lifecycle and is disposed
  by `onDispose`; it must not silently attach to the newly resolved panel.

  ```ts
  // Before: disposal is terminal for this OutputView instance; readiness is never recreated.
  resolveWebviewView(panel: vscode.WebviewView): void {
      this.panel = panel;
      this.createPanelHtml(panel, input);
      this.panelCreated();
  }

  // After: every resolve starts a new live lifecycle and readiness handshake.
  resolveWebviewView(panel: vscode.WebviewView): void {
      this.resetLifecycle(); // disposed = false; create a fresh whenReady/onReady pair
      this.panel = panel;
      this.createPanelHtml(panel, input);
      this.panelCreated(); // panel-scoped message + dispose subscriptions
  }
  ```

- [x] **`src/code-runner/CodeRunner.ts`, `src/code-runner/activateCodeRunner.ts`: save and acquire a live output
  view before starting.** Pass the active `TextDocument` through command activation into `runFile` (or otherwise
  preserve access to that document) so it can await `document.save()` before either run mode. If save returns false
  or throws, stop without starting a process. Keep the existing untitled/non-script validation. For bottom-panel
  Run Script, treat missing, disposed or panel-less `Views.output` as unavailable: execute
  `interactiveScript.bottomPanel.focus`, then await the live view's newly reset `whenReady`. Define a named
  `VIEW_READY_TIMEOUT_MS` constant (10,000 ms) and show a user-facing error if readiness does not arrive before
  that timeout; do not run after timeout. Apply the same unavailable-view path after hide → show → hide. Preserve
  the existing already-running guard and Run Script Separate behavior, apart from saving its document before it
  opens/runs its separate panel.

  ```ts
  // Before: undefined output is a silent no-op; a dirty document is not saved.
  if (Views.output) this.runProcessWithView(filePath, Views.output);

  // After (shape): save first, then focus and await a live bottom-panel view when needed.
  if (!(await document.save())) return;
  let view = Views.output;
  if (!view || view.disposed || !view.panel) {
      await vscode.commands.executeCommand("interactiveScript.bottomPanel.focus");
      view = await waitForOutputViewReady(VIEW_READY_TIMEOUT_MS);
  }
  this.runProcessWithView(filePath, view);
  ```

- [x] **`src/utils/hostCommands.ts` (new), `src/web-view/BaseView.ts`, `src/code-runner/RunningProcess.ts`: use one
  host-command map.** Add a module-owned map keyed by the existing command string for exactly `window.grid`,
  `window.text`, `file.open`, `file.save`, `file.openFolder` and `file.exists`. Export the shared dispatcher with
  this contract:

  ```ts
  export function handleHostCommand(
      message: ViewMessage<any>,
      reply: (message: ViewMessage<any>) => void
  ): boolean;
  ```

  It returns `true` when the map handled the command and `false` otherwise. Map handlers call the existing
  functions in `src/utils/common-commands.ts`; dialog and exists handlers send their replay/result through `reply`.
  In `BaseView.handleMessage`, call it with a callback to `messageToOutput` before forwarding an unhandled message
  to `onOutputMessage`. In `RunningProcess.handleCommand`, call it with a callback to `sendToProcess`, while keeping
  `script.stop`, `on.console*`, `output` and `output.clear` in their current script-specific handling. Keep
  `view.ready` and `script.start` in `BaseView` as webview-only behavior. Include `file.exists` in the common map
  even though none of the three current script-library APIs emits it; Python's command allowlist already names the
  string, and adding host support does not require a client change.

  ```ts
  // Before: each receiver has a separate if/else chain for the shared commands.
  if (isFileOpenCommand(message)) handleFileOpenCommand(message, replay);
  // ...duplicated in BaseView and RunningProcess...

  // After: both call the same module-owned dispatcher with their reply route.
  if (handleHostCommand(message, (response) => this.messageToOutput(response))) return;
  // RunningProcess uses: (response) => this.sendToProcess(response)
  ```

- [x] **Protocol scope and boundary.** This is explicitly **not a protocol change**: no command is added, removed,
  renamed or reshaped. `view.ready` and `script.start` remain webview-only; `on.console*` and `output.*` remain
  script-only; only host routing is consolidated. Both shared-command reply paths preserve the original command ID
  and response fields. No changes are needed in `shared/commands/*.ts`, `shared/ViewMessage.ts`,
  `shared_internal/grid-editor-commands.ts`, webview command senders/models, the JS/Python/PowerShell libraries,
  documentation/API descriptions or demos.

## Concerns

- **Lifecycle listener ownership:** `Views.setupView` must not subscribe repeatedly on each resolve, while its single
  listener must still remove the map entry after every disposal and permit re-registration. Keep panel-scoped VS
  Code subscriptions separate from the reusable `onDispose` event so resetting a view does not revive old webview
  listeners.
- **Run race:** after focus, resolve the currently registered output view and wait for that resolution's readiness
  promise. A timeout or failed save must leave the script unstarted and provide visible feedback. The agreed timeout
  is 10 seconds (`VIEW_READY_TIMEOUT_MS`); adjust it only if implementation evidence shows a real issue and record
  that evidence here before implementation.
- **`file.exists` direction:** currently the webview sends the command; Python's allowlist includes its name, but
  none of the current JS, Python or PowerShell public APIs emits it. Supporting the existing command from the
  script channel is a host-side compatibility completion, with unchanged request/reply shape. If source inspection
  during implementation finds an existing library sender omitted by this audit, retain the same map coverage and
  record the sender; do not change library protocol code.
- **Ordering:** US-008 owns `RunningProcess.run` launch/spawn/kill code and lands first. Limit this task's
  `RunningProcess` edits to shared dispatch and view-subscription/callback binding. US-010 owns GridView echo
  suppression and US-011 owns CSP/resource-root and document-delivery changes; do not absorb those edits here.
- **US-008 handoff:** US-008 moves launch selection and tree-kill code to `processLaunch.ts` and changes
  `RunningProcess.run`/spawn lifecycle. Keep the shared-command map in `src/utils/hostCommands.ts`; confirm the
  US-008 implementation leaves `RunningProcess.handleCommand` and the view event subscriptions available for this
  task's separate changes.

## Acceptance Criteria

Use the isolated test instance for this epic with `DEV_INSTANCE=epic2 DEV_CDP_PORT=9383 DEV_INSPECT_PORT=9384`.
Build the current branch with `npm run compile` before launching it. The repro commands below are driven with
`tools/repro/vs.mjs` and inspected with `tools/repro/exthost.mjs`; stop the instance when the checks finish.

1. **Hide → show → hide → script dialog:** start the instance and show Script UI, run `tools/repro/view-toggle.js`
   with `__viewCmd` set first to `interactiveScript.bottomPanel.removeView`, then to
   `interactiveScript.bottomPanel.focus`, and then remove it again. Run `tools/repro/raw-confirm.js`. The confirm
   dialog appears; answer it and verify the script prints the answer. Evaluate `tools/repro/state.js` with
   `exthost.mjs`; it reports `outputDisposed: false` for the currently re-resolved live output view. The process
   bound to a view that is actually disposed ends instead of continuing to post to it.
2. **Run before the panel has ever opened:** start a fresh test instance with a script editor open, without first
   opening Script UI. Run `Interactive Script: Run Script` through the palette (`tools/repro/vs.mjs palette`). The
   panel opens, `tools/repro/hello.js` runs, and its output appears. Repeat with a view that was opened and then
   hidden/disposed; the same focus/readiness path opens a live view and runs the script.
3. **Save before both run commands:** make an unsaved edit to `tools/repro/hello.js` that changes its output, then
   run `Interactive Script: Run Script`; the edited output appears. Repeat with `Interactive Script: Run Script
   Separate`; it opens a separate panel and runs the edited content. Cancel or force failure of the document save
   and confirm that neither command starts the script.
4. **Separate run remains functional:** run a saved script with `Interactive Script: Run Script Separate`; its
   separate output panel becomes ready and shows the script output. Closing that panel disposes its bound process
   and subscriptions.
5. **Grid `view.ready` reaches BaseView (bug 19):** before opening a grid fixture as the custom editor, use
   `tools/repro/exthost.mjs` to wrap `BaseView.prototype.handleMessage`, recording messages for which `this` is a
   `GridView` and capturing that instance's `whenReady` promise. Open a `*.grid.json` fixture in the grid editor.
   Confirm the wrapper sees `view.ready` from that GridView, and that the captured promise resolves. This proves
   the `GridView.handleMessage` → `super.handleMessage` path ran. The grid still initializes and renders; observing
   only the grid UI is insufficient because the prior drop had no visible symptom.
6. **Shared command dispatch:** exercise `window.grid`, `window.text`, `file.open`, `file.save`, `file.openFolder`
   and `file.exists` from the webview and script sides where senders exist. Confirm dialog/result replies return to
   the same origin (webview or process stdin) with their original command IDs. Send `file.exists` as a raw script
   protocol message and confirm its boolean result reaches stdin. Existing JS, Python and PowerShell library use
   remains unchanged.
7. **Compile:** `npm run compile` exits successfully.

## Files Changed

**Planned source changes:**

- `src/web-view/BaseView.ts`
- `src/web-view/OutputView.ts`
- `src/web-view/GridView.ts`
- `src/web-view/activateView.ts`
- `src/code-runner/CodeRunner.ts`
- `src/code-runner/activateCodeRunner.ts`
- `src/code-runner/RunningProcess.ts` (dispatch and view subscriptions only)
- `src/utils/hostCommands.ts` (new)

**No change:** `src/utils/common-commands.ts` (reuse its existing implementations); `src/utils/events.ts`;
`shared/commands/*.ts`; `shared/ViewMessage.ts`; `shared_internal/grid-editor-commands.ts`; all webview UI code,
including `webview-ui/src/components/OutputView/OutputView.tsx` and its model and the GridView model; all three
client libraries; demos and repro scripts; `doc/epics/EPIC-002.md`; and US-008, US-010 and US-011 task/source files.
The `shared/commands` files are protocol files and need **NO change**. This plan changes only host dispatch, not
protocol definitions or senders. No unit tests or test frameworks are proposed.

## Implementation notes

- Deviation: added an explicit untitled-document error in `CodeRunner`; untitled files remain unrunnable as planned.
- `npm run compile`: passed.
- Harness load (`node -e "require('./tools/repro/harness.js')"`): passed; `RunningProcess` loads with the current VS Code stub.
- Runtime and VS Code checks were run by Claude (see Verification).

## Verification

Test instance `epic2` (`npm run compile`, `restart --build`):

- Hide → show → hide (`view-toggle.js` with `removeView` / `focus` / `removeView`): `state.js` reports no output view;
  Run Script on `raw-confirm.js` reopens the Script UI, the dialog appears, the answer reaches the script, and
  `state.js` reports `output: true, outputDisposed: false, hasPanel: true` (bug 7).
- Fresh instance (`start --fresh`, panel never opened, extension not yet activated): Run Script on `hello.js` opens the
  Script UI and runs the script (bug 8a).
- An unsaved edit of `hello.js` (`EDITED BUT NOT SAVED`) is saved and that content runs (bug 8b); the file was restored
  afterwards.
- Run Script Separate opens its panel and runs the file; the panel's Run button restarts it (`script.start`).
- Grid editor: after opening `sample.grid.json`, the `GridView`'s `whenReady` resolves, so `view.ready` reaches
  `BaseView.handleMessage` through `super` (bug 19).
- Shared command map: `python_demo/components/ui_window_show_grid.py` opens `Data_from_your_script.grid.json`
  (script-side `window.grid`); a raw `file.exists` from a script (harness `e2e.js`) gets `{"exists":true}` back on
  stdin.
- Not checked: a cancelled or failing save (cannot be forced in the instance); the code returns before running in
  both cases.
