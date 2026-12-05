# Task Backlog

Ideas and future tasks not yet planned. Planned work is ordered in [roadmap.md](../roadmap.md).

- [ ] **Shared log-view package with Persephone.** The Script UI output view is the prototype of Persephone's LogView
  editor. Align the entry-type protocol first; extract a shared package only after roadmap phase 8, when both sides
  have the same structure. See [webview-migration.md §5](../reviews/webview-migration.md).
- [ ] **Persist CSV options per file** (header row, delimiter) in webview state; today they reset on every open.
- [ ] **Console redirection and stderr ordering.** `on.console.*` / `off.console.*` travel on the script's stdout, while
  stderr is a separate pipe, so a stderr write made right after subscribing or unsubscribing can overtake the command
  and be handled by the previous state (documented in `documentation/api.md`; found in EPIC-003, US-015). A library
  could flush a marker on stderr and let the host switch redirection when the marker arrives, if this matters to users.
- [ ] **Repros that use `tools/repro/.jslib` build it themselves.** `js-console-*.js` and others load a hand-compiled
  copy of the JS library that goes stale when the library changes (found in EPIC-004: it still required the removed
  `uuid`). A small prepare step (or `e2e.js` compiling it when older than the sources) would avoid false failures.
- [ ] **`@vscode/vsce` 3.x.** EPIC-004 pinned 2.32.0 (Node 16+). Move to 3.x when convenient; check its Node minimum
  against the CI and publisher Node versions.
- [ ] **GitHub Actions on their Node 24 majors.** The first CI run (EPIC-005) warns that `actions/checkout@v4`,
  `actions/setup-node@v4`, `actions/setup-python@v5` and `actions/upload-artifact@v4` target Node 20 and are forced
  onto Node 24. Move `ci.yml` and the publishers to the next majors when they are released and checked.
- [ ] **`window.grid` honours `columns`.** The host drops `WindowGridData.columns` (found in EPIC-005): the untitled
  grid document holds only the rows, and `GridView` opens it with `gridColumns: undefined`. Keep the columns with the
  untitled document while it is open (or write them into a `.grid.json` shape the editor reads), then let the agent
  tree's `grid.show` accept them too.
- [ ] **JS demo components under native Node type stripping.** Without ts-node, `demo/components/*.ts` files that
  import `./constants` (for example `ui.show.textBlock.ts`) fail with `ERR_MODULE_NOT_FOUND` (found in EPIC-005). Use
  explicit `.ts` import extensions in the demos (with `allowImportingTsExtensions` in `demo/tsconfig.json`) or document
  installing ts-node in `demo/`.
- [ ] **PowerShell demo files under Windows PowerShell 5.1.** `powershell_demo/components/show_text.ps1` (and any demo
  with non-ASCII text) is UTF-8 without a BOM, so `powershell.exe` 5.1 reads it as ANSI and prints `Elenaâ€™s` (found in
  EPIC-009; the host already receives the wrong text, so it is not a webview issue). Save the demos with a UTF-8 BOM, or
  keep them ASCII, and mention it for users' own scripts in the PowerShell docs.
