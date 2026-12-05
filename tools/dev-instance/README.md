# Isolated VS Code development instance

The commands in this directory use isolated user-data and extension folders under `.vscode-test/`.

Use `node tools/dev-instance/index.mjs start` for an Extension Development Host. To check an installed package,
build a VSIX and pass its path to `start --fresh --vsix`. The instance installs it with the matching VS Code CLI and
starts without `--extensionDevelopmentPath`:

```powershell
npm run build
node tools/dev-instance/index.mjs start --fresh --vsix "C:\path with spaces\interactive-script.vsix"
```

Stop an already running instance before requesting `--vsix`. `restart --hard` preserves the VSIX path and mode;
`--build` recompiles the extension but does not rebuild or reinstall the packaged VSIX. Rebuild the package and start
again to check package changes.

Use `start --extension <dir>` one or more times to load extra development extensions beside this repository. This
cannot be combined with `--no-extension` or `--vsix`; hard restart retains the extra extension paths. Use
`start --restricted` to copy `fixtures/restricted` to a unique OS temp folder and launch it with workspace trust enabled.
The restricted copy is recreated on hard restart. `--restricted` cannot be combined with `--workspace`.

See `node tools/dev-instance/index.mjs --help` for the command list. `answer --button <label> --date YYYY-MM-DD`
sets a native date input and dispatches input/change events; the date must be a valid calendar date. Use only one of
`--text`, `--check`, `--radio`, `--date`, `--select` (an `inline.select` option label) and `--record` per answer.

`answer --record <cell-text> --button <label>` searches every virtualized page of an open select-record grid. The text
must identify exactly one rendered data cell; the command selects its row (or checkbox in multiple mode), verifies the
selection, restores the grid scroll position and submits the button. Missing and duplicate matches are errors.

For real typing into a focused grid cell, use the webview target and the narrowly supported CDP input methods. In
PowerShell, quote the JSON argument with single quotes:

```powershell
node tools/dev-instance/index.mjs eval --target vscode-webview --cdp Input.insertText --params '{"text":"Ada"}'
node tools/dev-instance/index.mjs eval --target vscode-webview --cdp Input.dispatchKeyEvent --params '{"type":"keyDown","key":"Enter","code":"Enter","windowsVirtualKeyCode":13}'
```

Only `Input.insertText` and `Input.dispatchKeyEvent` are accepted by `--cdp`; ordinary `eval '<expression>'` remains
JavaScript evaluation. Select a target with `--target` when more than one webview is open.

The Script UI exposes a stable DOM contract for panel discovery and reading: `main[data-script-ui="output"]`, the
optional `header[data-output-header][data-file-path]`, the Run/Stop button's `data-output-action="run-stop"` and
`data-running="true|false"`, the Clear button's `data-output-action="clear"`, and the actual virtualized scroll
element `[data-output-list]`. Each mounted entry is `[data-output-entry]` with `data-command` and `data-command-id`.
Interactive entries expose `data-entry-state="open|answered"` on the input view and `[data-entry-buttons]` around the
real answer buttons. Native controls use `data-input-role="text|date|checkbox|radio|select|browse"`; the selected
answer has `data-selected="true"`. `answer` locates the latest open mounted entry, can set a native date with
`--date YYYY-MM-DD`, and checks native choice state. The panel reader uses these attributes and scrolls the
virtualized list to collect rows; a missing header identifies the bottom panel.

Grid inputs expose `[data-entry-grid][data-grid-kind="input"]`; select-record entries expose
`[data-entry-grid][data-grid-kind="select-record"]` and `data-grid-multiple="true|false"`. Their actual av-grid
scroller is `[data-grid-scroll]`. Rendered cells carry `data-script-row-key`; multi-select checkbox cells carry
`data-script-select-key`. These attributes let `answer --record` identify and select rows without relying on framework
classes. Grid input cells remain available to real CDP typing and clipboard shortcut checks.
