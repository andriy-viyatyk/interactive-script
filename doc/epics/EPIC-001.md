# EPIC-001: Patch release (roadmap phase 1)

**Status:** completed 2026-12-05 · **Started:** 2026-12-05 · **Roadmap:** [Phase 1 — Patch release](../roadmap.md#phase-1--patch-release-extension-1010-libraries-108)

## Goal

Stop the data loss and the broken Windows behavior that current users hit, with small local fixes in the current code
(no migration work), and prepare the release workflows so the three packages can be released separately. "Patch
release" is only the phase name: there is no intermediate release. The fixes land on the `refactoring` branch, and the
user releases everything once, at the end of the roadmap.

## Scope

| Roadmap ID | Source | Task |
|---|---|---|
| E2, E6, E15 (refactoring **A**) | [extension-and-libs.md](../reviews/extension-and-libs.md) bugs 2, 6, 15 | US-002 |
| E1, E3, E11 | bugs 1, 3, 11 | US-003 |
| E4, E18 (+ license metadata) | bugs 4, 18; §3 "PyPI metadata" | US-004 |
| B1–B6 (migration step 0) | [webview.md](../reviews/webview.md), [webview-migration.md §4.6](../reviews/webview-migration.md) | US-005 |
| B7, B8 (interim R5) | webview.md B7, B8, R5 | US-006 |
| Packaging and release | extension-and-libs.md §3; roadmap phase 1 "Packaging and release" | US-007 |

Out of scope here (later phases): the process-launch module (B), `BaseView` lifecycle (D), version-aware grid sync
(E), the protocol handshake (C), tooling/CI beyond the release tags (F, G), and every webview migration step after 0.

## Task breakdown

Each task is verifiable on its own; the two `RunningProcess.ts` tasks run in order (US-002 first, because US-003 then
changes only the spawn and kill code around the new reader).

1. **US-002 — Line reader for script output.** Replace `unprocessedLine` / `normalizeCommandLines` with a line reader
   for stdout and stderr (UTF-8 decoding across chunks, split on `\r?\n`, one `JSON.parse` per line, flush on
   `close`), and make the PowerShell library write each command on its own line. The host also tolerates two commands
   glued on one line (old PowerShell library versions in the wild). Repro: `tools/repro/chunking.js`,
   `count-output.js big-output-exit.js`, `BUSY=20 e2e.js ps-burst.ps1`, `big-command-timing.js`.
2. **US-003 — Stop ends the script; UTF-8 and unbuffered I/O.** Kill the process tree on Windows on stop and
   dispose; Python spawn environment `PYTHONIOENCODING=utf-8`, `PYTHONUTF8=1`, `PYTHONUNBUFFERED=1`; the Python
   library ends pending dialogs and exits on stdin EOF; the PowerShell library sets console input/output encoding to
   UTF-8. Repro: `stop-kill.js` (three scripts), `py-stdin-closed.js`, `py-unicode-out.py`, `py-unicode-in.py`,
   `ps-unicode.ps1`, `timing.js py-buffered.py`.
3. **US-004 — Python package installs and declares itself correctly.** Drop `dateutil`, `requires-python >=3.9`,
   license metadata. Verify: a clean venv import without `pystub`, `python -m build` metadata.
4. **US-005 — Grid editor data-loss fixes (B1–B6).** Re-parse the current document text on CSV option changes, lenient
   CSV parsing and no write from zero columns, CSV/JSON from `viewType`, columns recomputed on outside changes,
   monotonic row ids, refuse non-tabular JSON. Repro: `tools/repro-webview/02-csv.ts`, `04-grid-model.ts`, and the
   fixtures in the test instance.
5. **US-006 — Zero is displayed; long logs and big pastes stay fast (B7, B8).** Repro: `01-display-and-parse.ts`,
   `03-state-perf.ts`, `fixtures/zero.grid.json` in the test instance, a long log demo.
6. **US-007 — Packaging and release workflows.** `engines.vscode ^1.74`, `.vscodeignore`, per-package release tags,
   PyPI trusted publishing, README prerequisites. Verify: `vsce ls`, workflow review.

## Decisions

- **Python `dateutil` (roadmap open decision 3): drop it.** The only use is `tz.tzlocal()` in `input_date.py`; the
  standard library replaces it (`dt.astimezone()` with no argument, which applies the local offset in force at that
  instant, so daylight saving is handled; a fixed `datetime.now().astimezone().tzinfo` would shift dates across seasons). A dependency-free library is what the
  published 1.0.7 already promised (`dependencies = []`), and it avoids a new install requirement for users on
  locked-down machines. This also makes `requires-python >=3.9` the only floor.
- **Minimum VS Code (open decision 4): `^1.74`.** From 1.74 VS Code infers activation events for contributed
  commands, views and custom editors, so the stale `activationEvents` list can go. VS Code 1.74 is from November 2022;
  the cost of dropping 1.70–1.73 is negligible, and on those versions the extension does not activate correctly today
  anyway.
- **Host tolerance for glued commands (E2).** Released PowerShell library copies keep writing with `-NoNewline`, and
  users copy that file rather than install it, so old copies will stay around. The line reader therefore splits a line
  that contains several `[>-command-<]` markers into one command per marker. It never merges lines.
- **Kill strategy (E1).** Phase 1 keeps `shell: true` (removing the shell is refactoring B, phase 2) and kills the
  tree with `taskkill /pid <pid> /T /F` on Windows; other platforms keep `child.kill`. No new dependency (`tree-kill`
  is not added).
- **Release workflows.** Tags `ext-v*`, `js-v*`, `py-v*`. The extension workflow builds and uploads the VSIX as a
  workflow artifact; Marketplace publishing stays manual (it needs a publisher token the repo does not hold today).
  PyPI moves to trusted publishing (OIDC) without a password; **the user must register the GitHub workflow as a
  trusted publisher on PyPI before the next Python release.**
- **Versions: no bumps (user decision, 2026-12-05).** There is no patch release; everything is released once at the
  end of the roadmap. The extension (`1.0.10-dev`), the npm library (`1.0.7`) and the PyPI library (`1.0.7`) keep
  their versions. US-007 prepares the workflows for that final release; nothing is tagged, published or released.
- **PowerShell testing.** PowerShell 7 is not installed on the verification machine; PowerShell behavior is verified
  on Windows PowerShell 5.1 through `tools/repro/shim/pwsh.cmd`.

## Tasks

| ID | Title | Status |
|---|---|---|
| [US-002](../tasks/US-002-line-reader/README.md) | Line reader for script output; PowerShell writes one command per line | done |
| [US-003](../tasks/US-003-stop-and-encoding/README.md) | Stop ends the script; UTF-8 and unbuffered Python/PowerShell I/O | done |
| [US-004](../tasks/US-004-python-package-metadata/README.md) | Python package installs and declares itself correctly | done |
| [US-005](../tasks/US-005-grid-data-loss/README.md) | Grid editor data-loss fixes (B1–B6) | done |
| [US-006](../tasks/US-006-zero-and-state-perf/README.md) | Zero is displayed; long logs and big pastes stay fast (B7, B8) | done |
| [US-007](../tasks/US-007-packaging-release/README.md) | Packaging and release workflows | done |

## Found, not in scope

- `.vscodeignore` had `*.map` and `.vscode-test` glued on one line (`*.map.vscode-test`), so neither pattern worked;
  fixed in US-007 as part of the `.vscodeignore` item.
- `npm run lint` in `webview-ui` fails with 7 errors in `src/common/classes/view.tsx` (`Symbol` wrapper type, empty
  interface), present before this epic. The file goes away with the React removal (phase 8); fix earlier if CI lints.
- `vsce@2.15` refuses a manifest without `activationEvents`, so `package.json` keeps an empty array. Drop the property
  when phase 4 moves to `@vscode/vsce`.
- `tools/repro-webview/run.mjs` writes its bundles into the root `out/`; `out/*.mjs` is now excluded from the VSIX, but
  a separate output folder would be cleaner.
- Seen in the test-instance logs, already on the roadmap: `Error: write EOF` when a reply reaches a script that has
  exited (E14, phase 2) and broken JSON from a second `window.showGrid` with the same title (E5, phase 2).
- Not verified here: PowerShell 7 (`pwsh` is not installed; everything PowerShell ran on Windows PowerShell 5.1 through
  `tools/repro/shim/pwsh.cmd`), Python 3.9 at runtime (only a 3.9 grammar check), VS Code 1.74 itself (tested on the
  installed VS Code), and a global `ts-node` (the `.ts` demos ran through a scratch stand-in that bundles with esbuild).
- Before the final release: register `publish-python.yml` as a trusted publisher on PyPI (US-007).

## Upstream asks

*(none yet)*
