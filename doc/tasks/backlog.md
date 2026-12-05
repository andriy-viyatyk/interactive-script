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
