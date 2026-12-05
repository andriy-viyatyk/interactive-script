# US-011: Webview CSP and resource roots; document sent after `view.ready`

## Goal

Implement the last task in [EPIC-002](../../epics/EPIC-002.md): add a nonce-based Content Security Policy to every webview, restrict local resources to the extension's `media/` directory, validate separate-panel `script.start`, and send grid/CSV/graph document text after the webview is ready instead of embedding it in HTML. This addresses [extension review bug 20](../../reviews/extension-and-libs.md#20-webview-hardening-no-csp-wide-resource-roots-unchecked-scriptstart) and roadmap phase 2's 100k-row HTML-size issue. Repro coverage: `tools/repro-webview/run.mjs` with `01-display-and-parse.ts`, `02-csv.ts`, and the fixtures under `tools/repro-webview/fixtures/`; the 100k-row case is checked in the isolated VS Code instance as described below. Also cover `tools/repro/sample.grid.json`, any repository `*.fg.json`, and the JS, Python and PowerShell demos in the acceptance criteria.

This is investigation and planning only. Do not implement source changes, add tests, or commit as part of this task.

## Background

US-009 runs first. It makes `BaseView` methods prototype methods, restores the view lifecycle/readiness handshake, and adds the shared host-command map in `src/utils/hostCommands.ts`. Its plan states that `view.ready` and `script.start` stay webview-only. US-010 runs next. It replaces `GridView.skipDocumentChange` with per-view content-based echo suppression and records the last text sent to or received from the webview. Implement this task on top of those changes; reference `BaseView.createPanelHtml`, `BaseView.handleMessage`, `GridView.resolveCustomTextEditor`, `GridView.documentChanged`, and `GridView.updateDocumentContent` by function name. Do not restore the one-shot flag or duplicate US-009's dispatch work.

`BaseView.createPanelHtml` reads `media/.vite/manifest.json` and emits a base URI, stylesheet link, an inline `window.appInput` assignment, and the Vite entry module script. It currently has no CSP and serializes the full `WebViewInput` into that inline script. `BaseView.createPanel` already sets `localResourceRoots` to `<extension>/media`; `OutputView.resolveWebviewView` and `GridView.resolveCustomTextEditor` overwrite webview options with only `enableScripts`, restoring VS Code's broad default resource roots. The bottom panel's `retainContextWhenHidden` behavior comes from VS Code's view lifecycle and must remain intact.

The custom editor's `GridView.resolveCustomTextEditor` currently calls `getDocumentData`, which parses JSON in the host, displays a VS Code error on invalid JSON, then embeds the parsed value (or `undefined`) in `appInput`. CSV text is embedded directly. `GridViewModel.updateGridData` initializes from those `jsonData` / `csvData` fields and sends `view.ready` from `GridView.tsx`. The model already listens for `gridEditor.changed`, and `GridView.documentChanged` uses that same message to deliver external document edits to the webview. After US-010, the host's content marker must be updated before sending the initial text so the initial snapshot is not mistaken for an outside edit echo.

`App.tsx` chooses GraphView for explicit `viewType: "graph"`, or for `viewType: "json"` whose embedded JSON passes `isGraphData` in `useGraphData.ts`; otherwise it chooses GridView. `*.grid.json` files containing graph-shaped data therefore currently render as graphs. `.fg.json` is resolved by the custom editor as `viewType: "json"` and also depends on that content heuristic. Preserve both behaviors with a small framework-free entry bootstrap that receives the initial text, parses JSON once to select a view, and retains the parsed value only for GraphView. GridView receives the raw text and parses it through its existing `parseCurrentContent` path. This means a grid JSON document is parsed twice in the webview, which is acceptable for this interim implementation, including 100k-row files. CSV bypasses bootstrap JSON parsing.

For empty JSON text, initialize an empty grid (`[]`) rather than waiting for a message that can never arrive or leaving an uninitialized view. For malformed non-empty JSON, resolve to GridView and surface the parser error in the grid's existing error area; this replaces `getDocumentData`'s host modal and avoids embedding `undefined`. For CSV, the metadata's explicit CSV flag selects CSV parsing even when its text is empty. Graph-shaped content in `*.grid.json` remains a graph, matching today's `App.tsx` behavior; `*.fg.json` remains a graph when its content is valid graph JSON.

The Vite manifest names one entry chunk (`assets/index-BASbmlrf.js` in the inspected build), shared JS chunks, lazy-loaded GraphView, GridView and OutputView chunks, and a lazy date-picker chunk; `index.html` names one CSS file. Relative asset URLs resolve below the webview base URI. The inspected assets contain JavaScript and CSS; the inspected manifest/build has no font, image, or worker assets. A static scan of `media/assets/*.js` found no `new Function` or `eval(` use, so the policy does not need `unsafe-eval`. Emotion adds runtime style tags, so inline styles remain allowed until the later migration removes Emotion.

## Implementation Plan

- [x] **`src/web-view/BaseView.ts`: create a nonce, set the exact policy, and inline metadata only.** In `createPanelHtml`, generate a fresh cryptographic nonce per HTML load using Node crypto (for example, `randomBytes(16).toString("base64")`). Set the CSP meta tag before resource tags. Use this exact policy, with `panel.webview.cspSource` substituted at runtime:

  ```text
  default-src 'none'; img-src ${panel.webview.cspSource} data:; font-src ${panel.webview.cspSource} data:; script-src 'nonce-${nonce}' ${panel.webview.cspSource}; style-src ${panel.webview.cspSource} 'unsafe-inline';
  ```

  Put the nonce on both the inline `window.appInput` script and the Vite entry `<script type="module" ...>`. `script-src` includes `cspSource` because Vite's lazy `import()` chunks create additional script loads. Keep the existing stylesheet and base URI. If the bundle audit before implementation finds a new asset category, add only that category's required source and record the evidence; do not add `unsafe-eval` unless a required dependency is demonstrated to need it.

  Keep only small metadata in `window.appInput`: view type / title, explicit CSV flag, optional grid columns, and output-panel file name/path and header metadata. Exclude JSON or CSV document text and parsed document objects. Escape `<` in metadata JSON as today. Ensure title and file-name metadata are strings or existing `UiText` values and do not copy document contents into an alternate inline field.

  ```ts
  // Before: full input (including jsonData/csvData) is serialized into HTML; no policy or nonce.
  const jsonStr = JSON.stringify(webViewInput).replace(/</g, "\\u003c");
  panel.webview.html = `<head>...<script>window.appInput = ${jsonStr};</script>...`;
  // After: input contains metadata only; each load gets a new nonce and this exact CSP.
  const nonce = randomBytes(16).toString("base64");
  const policy = `default-src 'none'; img-src ${panel.webview.cspSource} data:; font-src ${panel.webview.cspSource} data:; script-src 'nonce-${nonce}' ${panel.webview.cspSource}; style-src ${panel.webview.cspSource} 'unsafe-inline';`;
  panel.webview.html = `<head><meta http-equiv="Content-Security-Policy" content="${policy}">...<script nonce="${nonce}">window.appInput = ${metadataJson};</script>...<script nonce="${nonce}" type="module" src="${scriptFileName}"></script></head>`;
  ```

- [x] **`src/web-view/OutputView.ts` and `src/web-view/GridView.ts`: restrict roots without changing scripts or lifecycle options.** For `OutputView.resolveWebviewView` and `GridView.resolveCustomTextEditor`, set `webview.options` to `enableScripts: true` and `localResourceRoots: [vscode.Uri.file(path.join(this.context.extensionUri.fsPath, "media"))]`. Keep the separate output panel's existing `BaseView.createPanel` roots. Preserve `enableScripts` and `retainContextWhenHidden` where each API currently uses them; do not weaken or remove the latter on the bottom panel. CSP applies through the shared `BaseView.createPanelHtml` path to the bottom panel, separate output panel, grid/CSV custom editor, and graph custom editor.

  ```ts
  // Before: these options override the default with scripts only.
  this.panel.webview.options = { enableScripts: true };
  // After: only extension-bundled media can be loaded as a local resource.
  this.panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.file(path.join(this.context.extensionUri.fsPath, "media"))],
  };
  ```

- [x] **`src/web-view/BaseView.ts` and `src/web-view/OutputView.ts`: scope `script.start` to the separate output panel.** Add `protected ownScriptPath?: string` to `BaseView`, and set it only in `OutputView.createOutputPanel` to the same path passed as that panel's `outputInput.filePath`. In the prototype `BaseView.handleMessage` branch created by US-009, accept the command only when this field is set and `message.data` exactly equals it. Otherwise warn and ignore it. Do not import `OutputView` into `BaseView`: `OutputView` already extends `BaseView`. Keep the existing Run button path in `webview-ui/src/components/OutputView/OutputView.tsx` working. The bottom panel does not send `script.start`; its output model handles incoming script messages and has no Run-again button. Keep the existing `Run Script` and `Run Script Separate` command flows from US-009 intact.

  ```ts
  // Before: any webview can ask the host to run any path.
  if (isScriptStartCommand(message)) {
      if (message.data) codeRunner.runProcessWithView(message.data, this);
  }
  // After: createOutputPanel sets this.ownScriptPath = filePath.
  if (isScriptStartCommand(message)) {
      if (this.ownScriptPath && message.data === this.ownScriptPath) {
          codeRunner.runProcessWithView(this.ownScriptPath, this);
      } else {
          console.warn("Ignored script.start from a webview without a matching separate output file", message.data);
      }
      return;
  }
  ```

  Use the existing US-009 dispatch mechanism. Keep the field unset for bottom panels and grid views, and clear it when resetting any reused lifecycle. The comparison is exact string equality, with no path normalization that could allow a different spelling to pass. Do not send a rejected path to the script runner.

- [x] **`src/web-view/GridView.ts` and `shared_internal/grid-editor-commands.ts`: deliver current text after ready.** Remove `getDocumentData` and its host document `JSON.parse` / `showErrorMessage` work. Build `WebViewInput` from metadata: JSON/graph uses the existing `json` view type; CSV uses the existing `grid` view type plus an explicit CSV flag; include title and columns metadata, but no `jsonData` or `csvData`. Override `GridView.handleMessage`: for each `view.ready`, await `super.handleMessage(message)` to resolve US-009's `whenReady`, read `this.document.getText()` at that moment, update US-010's per-view last-webview-text marker to that exact text, and post `gridEditorChangedCommand`. Do not add a `GridView` type check to `BaseView`. Re-sending the same current text on a second `view.ready` is intentional; the webview treats identical initial content as a no-op. Leave ordinary document changes routed through `GridView.documentChanged` and the same command.

  Reuse `gridEditor.changed` from `shared_internal/grid-editor-commands.ts`: it already carries a string in both directions, and GridViewModel already consumes it. Do not add a new command or change `shared/commands/` protocol. The first bootstrap listener must be installed before it sends initial `view.ready`; it captures the initial message before React mounts and makes it available to the view bootstrap. `GridView.tsx` may continue its existing later `view.ready`; the repeated text must not reset rows/focus or cause an echo. The bootstrap should handle the pre-ready interval safely: host edits before readiness are included because the host reads `document.getText()` on readiness; if an edit races the response, the latest text wins and US-010's marker stays consistent with the exact snapshot sent.

  ```ts
  // Before: parse in host and embed the complete document in appInput.
  const data = this.getDocumentData(document);
  const input = { viewType: this.type, gridInput: { jsonData: data, csvData: data } };
  // After: HTML has metadata only; after readiness send the current raw text over the existing internal message.
  const input = { viewType: this.type, gridInput: { isCsv: this.isCsv, gridTitle, gridColumns } };
  // GridView.handleMessage, after US-009 makes it a prototype override:
  if (isViewReadyCommand(message)) {
      await super.handleMessage(message);
      if (this.document) {
          const content = this.document.getText();
          this.lastWebviewText = content;
          this.messageToOutput(gridEditorChangedCommand({ content }));
      }
      return;
  }
  ```

- [x] **`webview-ui/src/main.tsx` and new framework-free `webview-ui/src/document-bootstrap.ts`: receive before React and choose the view.** Extract minimal startup work into framework-free TypeScript imported before React render. For grid/JSON custom editors, install `window.message` handling, send `commands.viewReady()`, wait for the first `gridEditor.changed`, and store its original text in a separate runtime object such as `window.initialDocument` (never back in `window.appInput`). For `viewType: "json"`, parse once in the bootstrap and run `isGraphData` to choose the view; retain the parsed value only when it is graph data. On malformed JSON select GridView, whose existing parser displays the error. For empty JSON select GridView and initialize it as `[]`. For CSV, preserve raw text, use the explicit CSV flag, and skip bootstrap JSON parsing. Keep existing behavior that graph-shaped `*.grid.json` files open in GraphView, and valid `*.fg.json` files open in GraphView. A non-graph valid JSON document goes to GridView.

  Update `GridViewModel.updateGridData` to initialize `currentContent` from `window.initialDocument.content` and use the existing `parseCurrentContent` path to initialize rows and columns. Preserve the raw empty string as the echo baseline while interpreting empty JSON as `[]` for parsing, so initialization does not write to the file. Malformed JSON reaches the existing grid parse error. Make `updateGridDataFromContent` ignore content equal to `currentContent`, so a second `view.ready` and identical re-send cannot clear focus or rebuild row IDs. Update `useGraphData.ts` / `GraphViewModel.loadData` to consume the parsed graph value from `window.initialDocument` for custom-editor input; retain the existing `graphInput` path for other callers. These are narrow reads/initialization changes, not new React components or React view logic. The framework-free bootstrap should stop handling its initial listener after it has delivered the first document; the mounted GridView model continues to handle subsequent changed-document messages.

  ```ts
  // Before: App inspects a host-embedded object before mounting a view.
  window.appInput.gridInput.jsonData = parsedDocument;
  isGraphData(window.appInput.gridInput.jsonData);
  // After: framework-free entry waits for host text, parses/selects once, then mounts React.
  const initial = await receiveInitialDocument(window.vscode);
  window.initialDocument = initial; // { content, graphData?, isCsv, viewKind }
  window.appInput.viewType = initial.viewKind === "graph" ? "graph" : initial.isCsv ? "grid" : "json";
  renderApp();
  ```

  Keep dev-mode mock-data startup working without a host; it should bypass the host handshake and continue using its mock `appInput` data. For output panels, keep their existing `OutputView` readiness message and do not wait for a document.

- [x] **`shared/types.ts`, `webview-ui/src/types.d.ts`, and `webview-ui/src/App.tsx`: type metadata/runtime state and use resolved kind.** Remove document-bearing fields from the host's custom-editor input (`jsonData` and `csvData`) or make them optional only for existing non-editor/mock callers; add the explicit CSV flag and a separate runtime global type for bootstrap result. `App.tsx` should branch on the resolved view kind placed by bootstrap rather than import/execute `isGraphData` on data. Keep the output branch and lazy imports. Minimal React edits are allowed only to read bootstrap state; all new parsing, first-message handling, duplicate suppression and graph selection belong in framework-free TypeScript.

  ```tsx
  // Before: React App decides graph vs grid by inspecting the embedded JSON object.
  window.appInput?.viewType === "json" && isGraphData(window.appInput?.gridInput?.jsonData)
  // After: framework-free bootstrap resolved the kind before React starts.
  window.initialDocument?.viewKind === "graph" || window.appInput?.viewType === "graph"
  ```

- [x] **`webview-ui/index.html` and bundle policy audit.** Do not add inline scripts/styles to source HTML for runtime use. Its favicon and startup CSS are not emitted as runtime bundle assets in the inspected Vite manifest; check the rebuilt manifest and `media/assets/*` for dynamic JS, CSS, fonts, images and workers. Re-scan built JS for `new Function` and `eval(`, and confirm lazy chunks load under the stated `script-src` without `unsafe-eval`. Vite's module entry must be the only script entry and carry the generated nonce.

## Implementation notes

- No source-plan deviations. Mock-data startup remains unchanged; graph detection is in framework-free bootstrap code so React does not inspect document data.
- `npm run compile` (root): passed.
- `npm run build` (`webview-ui`): blocked in Codex's sandbox (`spawn EPERM` from esbuild); Claude ran it: passes.
- `npm run lint` (`webview-ui`): 7 known pre-existing errors in `src/common/classes/view.tsx`; changed files add no lint errors.
- Existing `media/.vite/manifest.json` and JavaScript assets were scanned: no `new Function` or `eval(` matches and no font/image/worker assets. The rebuilt-bundle audit and VS Code test-instance checks remain for the reviewer.

## Verification

By Claude, after `npm run compile` and `npm run build` in `webview-ui` (rebuilt bundle: no `new Function` / `eval(`;
lint: only the 7 known `view.tsx` errors). Test instance `epic2`:

- Every webview (bottom panel, separate output panel, grid editor) has the CSP meta, `eval("1")` throws `EvalError`
  inside it, and lazy chunks plus Emotion styles load (styled demo text renders: colors, font size, background, boxed
  text). `exthost.log` holds one "webview without a content security policy" warning per extension-host start, logged
  at activation; re-resolving the panel and opening new grids and panels add none. VS Code's webview host checks every
  loaded document, so this is most likely the restored bottom panel's empty placeholder document, loaded before
  `resolveWebviewView` sets the HTML (the session before this task logged 4).
- Fixtures: `zero.grid.json` (0 displayed), `empty.grid.csv`, `options.grid.csv`, `ragged.grid.csv` render;
  a scratch `graph.fg.json` and a graph-shaped `graphish.grid.json` open as graphs (canvas); malformed JSON shows
  "JSON parse error: Unexpected end of JSON input" in the grid (no host modal); an empty `.grid.json` opens an
  editable empty grid.
- A generated 100,000-row `big.grid.json` (8.9 MB) shows `[100000 rows]` within about a second; the webview document is
  88 KB, `appInput` is 75 characters, and it holds no row data.
- `script.start` forged from the bottom panel and from a separate panel with another path: nothing runs. The separate
  panel's own Run button still restarts its file.
- Demos: `python_demo/demo.py` in a separate panel (styled text, confirm dialogs answered), `powershell_demo/demo.ps1`
  in the bottom panel (grid, exit 0), a native-Node `.ts` script and `raw-confirm.js` in the bottom panel with their
  dialogs answered; closing the separate panel ended its Python script.
- US-010's echo sequence still gives 0 / 1 / 0 (webview edit / outside edit / save) with the initial snapshot and the
  repeated `view.ready`.
- Not checked: a document change between webview creation and `view.ready` (the host reads `getText()` when the
  ready message arrives, so the latest text wins by construction).

## Concerns

- **CSP asset evidence:** inspected `media/.vite/manifest.json` lists the entry and lazy chunks for GraphView, GridView, OutputView and the date picker, plus one CSS file; `media/assets/` contains no font/image/worker files. Static scan found no `new Function` or `eval(` in built JS. The exact policy therefore allows `cspSource` and `data:` for image/font sources, `cspSource` plus nonce for scripts, and inline styles for Emotion. Recheck the build when implementing; a dependency/build update can change asset needs.
- **Graph detection cost and file identity:** the entry bootstrap parses JSON once to select GraphView and retains the parsed value for graphs. GridView then parses its raw text through `parseCurrentContent`; the second parse, even for 100k rows, is accepted for this interim implementation. Preserve the existing content heuristic for `*.grid.json` graph data and `*.fg.json`. A filename-only decision would change current `*.grid.json` behavior.
- **Initial and repeated readiness:** `view.ready` is sent from GridView after mount today. The bootstrap must send an initial readiness message before React mounts to avoid deadlock, then safely tolerate the component's later existing readiness message. The host's second snapshot is deliberately harmless through equality checking in the model; US-010's marker is written before each host post. If ready ownership changes, preserve BaseView.whenReady resolution for US-009 and grid initial-data delivery.
- **Invalid and empty input:** replace the host modal for invalid JSON with the grid's visible parse error; do not silently treat malformed text as an empty grid. Empty JSON text is explicitly an empty grid and empty CSV remains a valid blank CSV view. Keep file text unchanged until the user edits it.
- **`script.start` scope:** only `OutputView.createOutputPanel` sets `ownScriptPath`, to its own `outputInput.filePath`. The guard requires that field and exact path equality, without a circular import. Log rejected messages without sending them to the process runner. The bottom panel must never accept this command.
- **Ordering and boundaries:** US-009's `BaseView.handleMessage` and shared dispatch are prerequisites; US-010 owns content echo semantics. Apply this plan after both, preserving their method shapes and marker. No new React component, protocol command, library change, test framework or unit test is needed. `shared_internal` is reused without changing its message shape.
- The dashboard already has the epic task entries; it was left unchanged.

## Acceptance Criteria

Use the isolated VS Code instance with these exact environment values:

```powershell
$env:DEV_INSTANCE = 'epic2'
$env:DEV_CDP_PORT = '9383'
$env:DEV_INSPECT_PORT = '9384'
npm run compile
cd webview-ui
npm run build
cd ..
node tools/dev-instance/index.mjs start
```

1. **CSP and roots:** inspect `exthost.log`; it no longer contains `created a webview without a content security policy`. Open bottom Script UI, a `Run Script Separate` panel, JSON grid, CSV grid, and graph fixture. Their webview console has no CSP violations. Confirm scripts, lazy dynamic chunks and Emotion styles load. Confirm resource roots contain only `<extension>/media`; bottom-panel scripts remain enabled and context retention remains enabled.
2. **All fixture types:** open `tools/repro/sample.grid.json`, every JSON/CSV/graph fixture under `tools/repro-webview/fixtures/`, and any repository `*.fg.json`. Confirm JSON and CSV grids render, graph files render as graphs, and graph-shaped `*.grid.json` still renders as a graph. Confirm malformed JSON shows the webview grid parse error, the host does not run `JSON.parse`, and an empty JSON file opens an editable empty grid. Empty CSV opens as CSV.
3. **No document in HTML:** generate/open a 100k-row `*.grid.json`; confirm it loads and remains responsive. In the webview target evaluate:

   ```powershell
   node tools/dev-instance/index.mjs eval --target vscode-webview 'document.documentElement.outerHTML.length'
   ```

   HTML length stays small and does not scale with document size. Inspect `document.documentElement.outerHTML` to confirm it has the nonce/CSP and metadata only, with no row values or CSV text. The webview console reports no CSP violations.
4. **Pre-ready change and repeat ready:** while a custom editor is resolving, change the underlying document before the bootstrap is ready; the first content received is the latest document. Trigger a second `view.ready` and confirm the re-sent snapshot does not duplicate rows, clear focus, dirty the document, or create a webview echo. Then edit externally and confirm US-010's content-based echo handling sends the changed text once.
5. **Output demos and Run button:** run the JavaScript demos in `demo/`, Python demos in `python_demo/`, and PowerShell demos in `powershell_demo/` in the bottom panel and via `Interactive Script: Run Script Separate`. Confirm grids, dialogs, and styled text render. In a separate output panel, use its Run button and confirm it starts its own file.
6. **Forged `script.start`:** send a raw `script.start` from a panel with a different file path (and from the bottom panel); confirm it is logged and ignored, with no process launched. A matching path from the actual separate panel's Run button still works.
7. **Builds and asset audit:** `npm run compile` at repository root and `npm run build` in `webview-ui` exit successfully. Check rebuilt `media/.vite/manifest.json` and `media/assets/*`; no CSP violations occur and no `new Function` / `eval(` requirement justifies `unsafe-eval`.
8. Stop the isolated instance after verification:

   ```powershell
   node tools/dev-instance/index.mjs stop
   ```

## Files Changed

**Planned source changes:**

- `src/web-view/BaseView.ts` — CSP/nonce HTML generation, metadata-only input, own-script-path field and `script.start` guard.
- `src/web-view/OutputView.ts` — roots and separate-panel own script path for validation.
- `src/web-view/GridView.ts` — roots, metadata-only input, remove host document parse/error path, initial snapshot.
- `shared/types.ts` — metadata and runtime bootstrap types.
- `webview-ui/src/main.tsx` — framework-free bootstrap before React mount.
- `webview-ui/src/document-bootstrap.ts` — new framework-free first-document and view-kind bootstrap.
- `webview-ui/src/types.d.ts` — runtime bootstrap global type.
- `webview-ui/src/App.tsx` — consume resolved view kind.
- `webview-ui/src/components/GridView/GridViewModel.ts` — initialize from raw bootstrap content and ignore duplicate text.
- `webview-ui/src/components/useGraphData.ts` and `webview-ui/src/components/GraphView/GraphViewModel.ts` — consume bootstrap graph value.

**No change:** `shared_internal/grid-editor-commands.ts` (reuse existing `gridEditor.changed` unchanged); `shared/commands/*.ts`, `shared/ViewMessage.ts`, `src/utils/hostCommands.ts` and US-009's other host-command dispatch; US-010's echo contract beyond setting its marker before posting; `webview-ui/src/components/useGridData.ts`; `webview-ui/src/components/GridView/GridView.tsx` and `webview-ui/src/components/OutputView/OutputView.tsx` command behavior; `webview-ui/vite.config.ts` unless the asset audit proves a Vite change is needed; `webview-ui/index.html` runtime behavior; JS, Python and PowerShell libraries; demos; repro scripts; task dashboard; EPIC-002 decisions. No `shared/commands/` protocol change, library/API/documentation/demo protocol change, or library dependency change is required. No unit tests or test frameworks are proposed.
