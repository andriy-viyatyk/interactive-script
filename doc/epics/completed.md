# Completed Epics

Completed epics, newest first.

## EPIC-002 — [Extension host refactoring (roadmap phase 2)](EPIC-002.md)

**Completed 2026-12-05.** Planned and implemented by Codex (plans on the policy model, implementation on Luna); led,
reviewed and verified by Claude. No version bumps and no release.

- [x] [US-008: Process-launch module](../tasks/US-008-process-launch/README.md) — no shell (`report%OS%.js` and
  `a&b (copy).js` run literally), project-local ts-node → PATH ts-node → native Node type stripping, `pwsh` →
  `powershell.exe`, one validated `cmd.exe` wrapper for batch runtimes, workspace folder of the script as cwd, Python
  environments API, clear launch errors, stdin errors logged. E9, E10, E14, E17.
- [x] [US-009: `BaseView` lifecycle, run before the panel exists, one command-handler map](../tasks/US-009-view-lifecycle/README.md)
  — hide/show/hide then run works, Run Script opens the panel on a fresh window, unsaved edits are saved and run,
  `view.ready` reaches the grid's base class, `src/utils/hostCommands.ts`. E7, E8, E19.
- [x] [US-010: Grid editor sync by content](../tasks/US-010-grid-sync/README.md) — echoes 1/2/2 → 0/1/0 (webview
  edit / outside edit / save), two editors on one file stay in sync, `Report-2.grid.json` for a second
  `window.showGrid`, file name as tab title. E5, E13, E16.
- [x] [US-011: Webview CSP and resource roots; document sent after `view-ready`](../tasks/US-011-webview-hardening/README.md)
  — nonce CSP on every webview (`eval` blocked), `media/` as the only resource root, `script.start` only for a separate
  panel's own file, a 100k-row grid opens with an 88 KB webview document. E20.

Verified with the repro scripts, the JS/Python/PowerShell demos and the isolated VS Code test instance (each task's
"Verification" section). Left open: the epic's "Found, not in scope" (JS library default import under native Node →
phase 3; PowerShell 7, the Python environments API and a real multi-root workspace not tested).

## EPIC-001 — [Patch release (roadmap phase 1)](EPIC-001.md)

**Completed 2026-12-05.** Planned and implemented by Codex (plans on Terra, implementation on Luna); led, reviewed and
verified by Claude. No version bumps and no release: everything ships once at the end of the roadmap.

- [x] [US-002: Line reader for script output; PowerShell writes one command per line](../tasks/US-002-line-reader/README.md)
  — UTF-8 across chunks, one parse per line, idle flush so old PowerShell copies keep working, finish shortly after
  `exit` when a grandchild holds the pipes. E2, E6, E15.
- [x] [US-003: Stop ends the script; UTF-8 and unbuffered Python/PowerShell I/O](../tasks/US-003-stop-and-encoding/README.md)
  — `taskkill /T /F` on Stop and panel close; Python UTF-8 and unbuffered; Python library raises `EOFError` on stdin
  EOF; PowerShell console I/O in UTF-8. E1, E3, E11.
- [x] [US-004: Python package installs and declares itself correctly](../tasks/US-004-python-package-metadata/README.md)
  — no `dateutil` (daylight-saving-correct `astimezone()`), `requires-python >=3.9`, ISC license file. E4, E18.
- [x] [US-005: Grid editor data-loss fixes (B1–B6)](../tasks/US-005-grid-data-loss/README.md) — current text on option
  changes, lenient CSV, format from file type, columns recomputed, monotonic row ids, non-tabular JSON refused.
- [x] [US-006: Zero is displayed; long logs and big pastes stay fast (B7, B8)](../tasks/US-006-zero-and-state-perf/README.md)
  — 10,000 messages 38 s → 20 ms; a 10×20 paste near the end of 50,000 rows 7.6 s → 40 ms (model path).
- [x] [US-007: Packaging and release workflows](../tasks/US-007-packaging-release/README.md) — VS Code ≥ 1.74,
  `.vscodeignore` (0 maps, no dev files), tags `ext-v*` / `js-v*` / `py-v*`, PyPI trusted publishing, prerequisites docs.

Verified with the repro scripts, the demos and the isolated VS Code test instance (each task's "Verification"
section). Left open: the epic's "Found, not in scope" (PowerShell 7, Python 3.9 runtime and VS Code 1.74 not tested;
PyPI trusted-publisher registration needed before the final release).

