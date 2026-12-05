# Completed Epics

Completed epics, newest first.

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

