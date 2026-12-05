# Active Work Dashboard

Overview of active and planned epics and tasks.

- Direction and phases: [roadmap.md](roadmap.md)
- Epic docs: [epics/](epics/) · completed epics: [epics/completed.md](epics/completed.md)
- Completed tasks: [tasks/completed.md](tasks/completed.md)
- Ideas not yet planned: [tasks/backlog.md](tasks/backlog.md)

## Active

*(none)*

## Planned

Roadmap phases, not yet split into epics and tasks:

- [ ] [Phase 1 — Patch release](roadmap.md#phase-1--patch-release-extension-1010-libraries-108): data loss in the grid editor, Windows stop / encoding / PowerShell output, PyPI install, packaging and release workflows
- [ ] [Phase 2 — Extension host refactoring](roadmap.md#phase-2--extension-host-refactoring)
- [ ] [Phase 3 — Protocol and libraries](roadmap.md#phase-3--protocol-and-libraries)
- [ ] [Phase 4 — Tooling and CI](roadmap.md#phase-4--tooling-and-ci)
- [ ] [Phase 5 — Webview foundation](roadmap.md#phase-5--webview-foundation-migration-steps-12)
- [ ] [Phase 6 — Grid editor on av-grid, framework-free](roadmap.md#phase-6--grid-editor-on-av-grid-framework-free-migration-step-3)
- [ ] [Phase 7 — Graph view, framework-free](roadmap.md#phase-7--graph-view-framework-free-migration-step-4)
- [ ] [Phase 8 — Script UI output view, framework-free](roadmap.md#phase-8--script-ui-output-view-framework-free-migration-steps-56)

---

## How this dashboard works

Each section lists epics as top-level items and tasks as sub-items:

```
- **EPIC-XXX** — [Title](epics/EPIC-XXX.md)
  - [ ] [US-YYY: Task title](tasks/US-YYY-short-name/README.md)
- *(no epic)*
  - [ ] [US-ZZZ: Standalone task](tasks/US-ZZZ-short-name/README.md)
```

`[ ]` = open or implemented but not yet completed; `[x]` = completed (moves to the completed lists).
