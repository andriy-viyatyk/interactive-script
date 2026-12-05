# US-010: Grid editor sync by content; unique untitled grids; file name as tab title

## Goal

Implement refactoring E for [EPIC-002](../../epics/EPIC-002.md): fix [extension review bugs 5, 13 and 16 and §2 E](../../reviews/extension-and-libs.md#2-refactoring-proposals). Suppress redundant grid updates by content, preserve separate untitled grids, and let VS Code name editor tabs. Repros: `grid-count.mjs` with `grid-webview-edit.mjs`, `grid-edit.js` and `grid-save.js`; `window-grid-twice.js`; and a screenshot for the tab title.

## Background

`GridView.resolveCustomTextEditor` installs a document listener per view. `activateView` creates a new `GridView` for each panel and registers `supportsMultipleEditorsPerDocument: true`. Today `updateDocumentContent` sets a one-shot `skipDocumentChange`, replaces the document with an out-of-range end line, and the listener calls `documentChanged` for dirty-state events as well as text changes. A save or one edit can produce multiple events. Each incoming `gridEditor.changed` makes `GridViewModel.updateGridDataFromContent` parse the entire text; `parseCurrentContent` assigns fresh row IDs and clears focus. US-005 made the webview keep its current content and send serialized text from `onDataChanged`; incoming messages still reparse. The protocol carries a string in both directions.

`handleWindowGridCommand` sanitizes the title, constructs a fixed `untitled:` URI and inserts JSON at position zero. Repeating the title prepends another JSON value to the still-open document. `GridView.resolveCustomTextEditor` also sets the panel title to the full `document.fileName`; VS Code can provide the tab label. The `gridTitle` metadata is a separate in-webview heading. The `package.json` custom editor selectors cover `.grid.json`, `.grid.csv`, `.fg.json`, and untitled `.grid.json`; opening via `activateView` also permits other files.

US-009 runs first: it makes `BaseView` methods prototype methods, moves common command dispatch to a shared map, and makes `GridView.handleMessage` call `super.handleMessage`. Apply the steps below to that resulting code; do not reimplement US-009. US-011 later owns CSP and moving initial document delivery out of HTML. Keep `handleWindowGridCommand(message: WindowGridCommand)` callable with its current signature.

## Implementation plan

- [x] In `src/web-view/GridView.ts`, replace `skipDocumentChange` with a **per-instance** last-webview-text value. Initialize it from the document's raw text when resolving the editor, alongside the initial HTML data; retain the existing parsed JSON/CSV initialization. In the `onDidChangeTextDocument` listener, match the document URI and ignore `e.contentChanges.length === 0`. In `documentChanged`, read `document.getText()`, return if equal to the last text received from or sent to this view, otherwise record the text **before** posting `gridEditorChangedCommand({ content })`. Never use one shared value across panels.

  ```ts
  // before
  if (this.skipDocumentChange) { this.skipDocumentChange = false; return; }
  this.messageToOutput(gridEditorChangedCommand({ content: document.getText() }));
  // after (after filtering empty contentChanges in the listener)
  const content = document.getText();
  if (content === this.lastWebviewText) return;
  this.lastWebviewText = content;
  this.messageToOutput(gridEditorChangedCommand({ content }));
  ```

  In `updateDocumentContent`, record the incoming text before applying the edit so the originating view suppresses its own event. A second view has its own last text, so it forwards the changed text once. Undo and redo are ordinary content changes: forward them whenever their text differs from that view's last text, including a return to an older value. If the document already contains the incoming text, skip the no-op edit. Account for asynchronous/failed `applyEdit`: serialize incoming edits per view, check its boolean result and exceptions, and reconcile the view with the actual current document on failure without leaving a false echo marker. Do not overwrite a more recent marker when an earlier asynchronous operation finishes; check the current document and outstanding operation before reconciliation. Validate rapid edits and interleaved outside edits in the instance; do not claim simultaneous conflicting edits have merge semantics.

- [x] In `GridView.updateDocumentContent`, replace the entire current text using positions derived from that same current text immediately before building the edit:

  ```ts
  // before
  new vscode.Range(0, 0, this.document.lineCount,
      this.document.lineAt(this.document.lineCount - 1).text.length)
  // after
  const oldText = this.document.getText();
  new vscode.Range(this.document.positionAt(0), this.document.positionAt(oldText.length))
  ```

  An empty document has both positions at `(0, 0)`, so replacement inserts the new text. This also handles a final newline and avoids the invalid `lineCount` end line. Preserve JSON and CSV content verbatim.

- [x] In `src/utils/common-commands.ts`, keep `handleWindowGridCommand`'s title sanitization and signature. Choose the first free name `title.grid.json`, `title-2.grid.json`, `title-3.grid.json`, etc. Compare candidate untitled URI identities against currently open `vscode.workspace.textDocuments` with `uri.scheme === "untitled"`; use URI identity consistently rather than comparing unrelated file documents. A closed untitled document no longer occupies the name. Serialize concurrent calls through name selection and document creation, or reserve candidate URIs until creation completes and release reservations in `finally`, so two calls cannot select the same still-unopened URI. Open the selected untitled document, verify it is empty, and replace its full validated range with `JSON.stringify(message.data?.data ?? [], null, 4)`; check `applyEdit` succeeds before opening the custom editor. Never replace an occupied document if a candidate became occupied; retry selection. The resulting text must equal that JSON exactly, without appending or prepending.

  ```ts
  // before
  const untitledUri = vscode.Uri.parse(`untitled:${title}.grid.json`);
  edit.insert(untitledUri, new vscode.Position(0, 0), initialContent);
  // after: select/reserve the first free untitled URI, open its empty document
  const untitledUri = firstFreeUntitledGridUri(title); // checks open documents and reservations
  edit.replace(untitledUri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), initialContent);
  ```

  The helper name is illustrative; retain the existing `vscode.openWith` options. Handle failure without opening a partially initialized editor or leaving a permanent reservation.

- [x] In `GridView.resolveCustomTextEditor`, remove `this.panel.title = document.fileName`. Also set the separate `gridTitle` metadata to `path.basename(document.fileName)`: the heading is visible inside the webview and should match the concise file name, rather than expose a full path. Existing `path` import already supports this. Leave `createPanelHtml` and document delivery alone.

  ```ts
  // before
  this.panel.title = document.fileName;
  gridTitle: document.fileName,
  // after: VS Code supplies the panel title
  gridTitle: path.basename(document.fileName),
  ```

## Concerns

- The epic explicitly selects comparison with the last text, not document versions. The marker represents each panel's last received/sent text, not a global document cache; updating it on sends is essential for undo/redo and multiple views. JSON initial data is parsed and reserialized by the webview, so initialize from the raw host document, not the webview's canonical serialization. In-flight edits, failed edits, and out-of-order interleaving need the checks above; content equality alone is not a conflict-resolution algorithm.
- Free-name allocation must include pending creations as well as open documents to cover overlapping calls. Only open untitled documents and short-lived reservations count; a closed document frees its name. Keep the actual URI comparison compatible with VS Code's URI handling, including title sanitization and the `data` fallback.
- `window-grid-twice.js` currently returns `validJson` only for the first URI and does **not** report a document count or validate the second JSON. Supplement it with the inspection below; do not mistake its existing output for proof of two documents. `grid-count.mjs` selects the first matching webview, so inspect both panels separately for the two-view scenario.
- **Keep the concurrency handling small (review note).** One per-view promise chain for incoming edits and one module-level `Set` of reserved untitled URIs are enough; no queues, locks or retry loops beyond re-selecting a name once.
- The explicit output contract for creation of this document permits only this file; `doc/active-work.md` already lists US-010 under EPIC-002 but its entry is not linked. Linking it is deferred rather than editing another file in this planning task. No epic decision was found to be contradicted by the inspected source.

## Acceptance criteria

Run from the repository root in PowerShell against the isolated VS Code test instance. Use a disposable copy or restore `tools/repro/sample.grid.json` after saving; the existing `grid-open.js` hard-codes `c:/projects/interactive-script/tools/repro/sample.grid.json`. The commands below assume this checkout path. `exthost.mjs` honors `DEV_INSPECT_PORT` (despite its 9344 comment); `vs.mjs`, `grid-count.mjs` and `grid-webview-edit.mjs` honor `DEV_CDP_PORT`. The listed scripts do not hard-code a port; their defaults are 9344/9343. Set all three variables in every shell used:

```powershell
$env:DEV_INSTANCE = 'epic2'
$env:DEV_CDP_PORT = '9383'
$env:DEV_INSPECT_PORT = '9384'
npm run compile
node tools/dev-instance/index.mjs start
node tools/repro/exthost.mjs (Get-Content -Raw tools/repro/grid-open.js)
node tools/repro/grid-count.mjs install
node tools/repro/grid-webview-edit.mjs 1
node tools/repro/grid-count.mjs
node tools/repro/exthost.mjs (Get-Content -Raw tools/repro/grid-edit.js)
node tools/repro/grid-count.mjs
node tools/repro/exthost.mjs (Get-Content -Raw tools/repro/grid-save.js)
node tools/repro/grid-count.mjs
```

Wait for each edit/event to settle before reading the counter. Starting with a clean document, the counts in order are:

| Operation | Messages received by originating grid |
|---|---:|
| First webview edit | 0 |
| Outside text edit | 1 |
| Save | 0 |

Repeat outside changes and undo/redo in a text editor: each distinct actual content transition reaches the grid once; dirty-state-only events and repeated identical content reach it zero times. Open two grid editors on the same document in separate groups, count messages separately, and edit each in turn: the originating panel gets zero echoes and the other gets one update with the correct text; undo/redo reaches both when appropriate. Check real cell edits retain focus and row IDs in the originating panel, and rapid edits, an interleaved outside edit, failed/no-op edits, multiline text, a final newline, and replacement of an empty document do not lose or duplicate text. Check both JSON and CSV.

With no open `Report*.grid.json` untitled documents, run:

```powershell
node tools/repro/exthost.mjs (Get-Content -Raw tools/repro/window-grid-twice.js)
node tools/repro/exthost.mjs '(() => { const m = require.cache[Object.keys(require.cache).find(k => k.endsWith("extension.js") && k.includes("interactive-script"))]; const v = m.require("vscode"); return v.workspace.textDocuments.filter(d => d.uri.scheme === "untitled" && /^Report(-2)?\.grid\.json$/.test(d.uri.path)).map(d => ({ uri: d.uri.toString(), text: d.getText(), validJson: (() => { try { JSON.parse(d.getText()); return true; } catch { return false; } })() })); })()'
```

The first command reports `validJson: true`. The inspection returns exactly two documents, `untitled:Report.grid.json` and `untitled:Report-2.grid.json`, each `validJson: true` and each text exactly its respective four-space `JSON.stringify` of `[{run: 1}]` and `[{run: 2}]`. Verify the first stays unchanged after the second call, repeat concurrently, test gaps and close one untitled document then confirm its name is reused. Also check no-title fallback and sanitized titles.

Take `node tools/dev-instance/index.mjs screenshot <output.png>` with a grid file open: its tab shows the file name, not the full path, and the grid heading shows the base name. `npm run compile` exits 0. Stop the test instance when finished:

```powershell
node tools/dev-instance/index.mjs stop
```

## Files changed

- Planned implementation: `src/web-view/GridView.ts`, `src/utils/common-commands.ts`.
- No changes: `src/web-view/BaseView.ts`, `src/web-view/activateView.ts`, `package.json`, `shared_internal/grid-editor-commands.ts`, `shared/commands/window.ts`, `webview-ui/src/components/GridView/GridViewModel.ts`, other webview code, libraries, protocol docs or demos, and the existing repro scripts. No unit tests or test frameworks. US-009 and US-011 own their neighboring changes.

## Implementation notes

- Deviations: none. The plan's per-view promise chain and reserved untitled URI set are used; no VS Code or webview API changes were needed.
- `npm run compile`: passed (exit 0).
- `node -e "require('./tools/repro/harness.js')"`: passed; compiled `RunningProcess` loaded with the existing `vscode` stub, so no stub additions were needed.
- Review fix (Claude): when `applyEdit` fails, the view now also receives the document's actual text, so the grid
  does not keep showing content the document does not hold (the plan's "reconcile the view").

## Verification

Test instance `epic2`, by Claude:

- Bug 13 sequence on `sample.grid.json` (`grid-count.mjs install`, then `grid-webview-edit.mjs`, `grid-edit.js`,
  `grid-save.js`): 0 / 1 / 0 `gridEditor.changed` messages (before: 1 / 2 / 2). The fixture was restored afterwards.
- Two grid editors on one file (separate groups, a counter in each webview): an edit sent from grid A reaches grid B
  once and A zero times, and the reverse; `undo` in a text editor on the same file reaches both grids once with the
  undone text.
- `window-grid-twice.js`: `validJson: true`; the open untitled documents are `untitled:Report.grid.json` with
  `[{"run":1}]` and `untitled:Report-2.grid.json` with `[{"run":2}]` (bug 5).
- Screenshot: the grid editor tab reads `sample.grid.json`, not the full path (bug 16).
- Not checked separately: CSV (same code path; US-011 opens the CSV fixtures), a failing `applyEdit` (cannot be
  forced), name reuse after closing an untitled grid (VS Code keeps closed untitled documents in `textDocuments`
  until it disposes them, so reuse can be delayed).
