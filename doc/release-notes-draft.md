# Release notes draft (for the user's release)

**Status:** draft, written at the end of the 2026-12 roadmap (EPIC-001..009). Nothing has been released, tagged or
published, and no version was bumped: the extension is still `1.0.10-dev`, `interactive-script-js` and
`interactive-script-py` are still `1.0.7`, the PowerShell library file still says `1.0.1`. Choose the versions when you
release. Details per change are in [epics/completed.md](epics/completed.md) and the task documents.

## Extension (Marketplace)

### New

- **Agent and board access.** The `interactiveScript.call` command exposes an ai-vision tree (`panel`, `scripts`,
  `grid`, `guides`), so an AI agent or a vscode-persephone-boards board can push log lines and dialogs to the Script UI
  panel, read it, get dialog answers, run and stop workspace scripts, and open grids. Turn it off with the
  `interactiveScript.agentAccess` setting (user level, default on). Refused in Restricted Mode; `scripts.run` accepts
  only workspace files. User page: `documentation/agent-access.md`.
- **Protocol handshake.** Each library sends a one-way `hello` with its protocol version; the panel warns once when a
  library is newer than the extension (`documentation/compatibility.md`).
- **Grid editor rewritten on av-grid** (framework-free): edits 100k-row files (CSV opens in about 0.4 s instead of
  0.85 s; a JSON range delete takes 1 s instead of 2.2 s), filters with a filter bar, one document save per user action,
  Edit Columns on a grid (show/hide, rename key, caption, type, add/delete), copy as JSON / CSV / formatted, save as.
  Enter after a cell edit now moves down (as in spreadsheets); see `documentation/grid.md`.
- **Script UI panel rewritten** (framework-free, EPIC-009): long logs render about three times faster (a 10,000-line
  loop: about 2 s instead of 7 s, without UI stalls); the date dialogs use a native date field with the system picker
  instead of an always-open calendar; text inputs keep the normal Cut / Copy / Paste context menu; select record offers
  column filters.

### Fixed

- **Data loss in the grid editor:** a CSV option change no longer discards edits made since opening (B1); a CSV with a
  short row opens instead of becoming empty, and a zero-column grid never writes the file (B2); an empty `.grid.csv` is
  no longer turned into JSON (B3); outside column changes are picked up (B4); row ids no longer repeat after the file
  grows outside the grid (B5); JSON that is not an array of objects is refused instead of rewritten (B6).
- Grid editor: `0` is displayed and searchable (B7); nested values show as JSON and are read-only (B9); clearing a
  number cell removes the value instead of writing `0` (B10); a type change to number keeps decimals (B11); a range
  delete is one save, not one per cell (B12); Light+ header text and borders are readable (B13); copying an empty cell
  copies nothing instead of `undefined` (B17); numbers stored as text sort as numbers (B18); filters reset when the
  columns change (B19); deleting every CSV row keeps the header (B20); the native context menu works in text inputs
  (B21); two editors on one file stay in sync; CRLF files no longer re-parse after every edit.
- Script UI: a long-running script no longer freezes the panel (B8); a preset date-only value no longer shows one day
  early west of UTC (B14); `gridInput` without `columns` shows the `result` columns (B15); `hidden` / `readonly` columns
  work in output grids and select record (B16); commands the panel does not know (for example from a newer library) are
  ignored instead of leaving empty rows.
- **Windows process handling:** Stop and closing the panel end the whole process tree (a Python script waiting on a
  dialog ends) (E1); scripts start without a shell, so file names with `%`, `&`, spaces or non-ASCII characters run
  literally (E9, E10, E14, E17); UTF-8 both ways for Python and PowerShell (E3); Python output appears as it is printed
  (E11); a PowerShell script's commands are no longer merged on one line (E2); multi-chunk and multi-byte output is
  decoded correctly (E6, E15).
- Script launch: project-local `ts-node`, then `ts-node` on PATH, then Node's own TypeScript support; `pwsh`, then
  `powershell.exe`; the Python interpreter from the Python extension; the script's own workspace folder as working
  directory; clear errors when a runtime is missing.
- Panel lifecycle: hiding and showing the panel no longer loses the next run (E7, E8); Run Script opens the panel when it
  was never opened; unsaved edits are saved before running (E19).
- Webview hardening: a Content Security Policy, resources only from `media/`, `script.start` only for a separate panel's
  own file (E20); big grid files are sent after the webview is ready instead of embedded in its HTML.

### Removed

- **The `*.fg.json` force-graph view** (experimental, never documented). Such files now open in VS Code's text editor;
  Persephone's force-graph board covers this use (EPIC-008).

### Under the hood

- Requires VS Code 1.74 or later.
- One bundled `out/extension.js` (esbuild), packaged with `@vscode/vsce`: the VSIX is 158 KB in 24 files (it was 492 KB
  in 280 files before the roadmap). The webview loads 96 KB gzipped for the Script UI (was 155 KB plus 103 KB later)
  and 89 KB for the grid editor (was 241 KB).
- The webview ships no UI framework: React, Emotion, zustand, immer, react-dnd, react-datepicker, d3 and the rest are
  gone (one runtime dependency left, av-grid); the views are framework-free TypeScript.
- CI on every push (`windows-latest`) builds and checks everything and uploads the VSIX; publishing runs only on
  `ext-v*` / `js-v*` / `py-v*` tags.

## JS library `interactive-script-js`

- Works as a default import under Node's native TypeScript and ESM (`import ui from "interactive-script-js"`), with
  `require`, and with ts-node.
- A script ends after its last line (stdin no longer keeps Node alive when nothing is pending).
- `unsubscribe()` of a console subscription works (`off.console.*`); output written inside a console callback no longer
  loops (E12).
- `completeWhenPromise` (the old `conpleteWhenPromise` stays as a deprecated alias).
- Sends the `hello` handshake; `uuid` dependency removed (`crypto.randomUUID()`).

## Python library `interactive-script-py`

- Installs cleanly: no undeclared `dateutil`, `requires-python >= 3.9`, license metadata fixed (E4, E18).
- `show.text_block` returns an updatable `TextBlock`; `ui.ping()` added.
- `unsubscribe()` of a console subscription works; raises `EOFError` when stdin closes.
- UTF-8 and unbuffered output under the extension; sends the `hello` handshake.

## PowerShell library (`interactive-script-ps.ps1`)

- One command per line (no `-NoNewline`), UTF-8 console I/O.
- New: `clear`, `output_append` / `output_clear`, styled log text.
- Table-driven (1,288 → 262 lines) with an identical command stream for every existing member; sends the `hello`
  handshake.

## Compatibility

- Scripts written for the published libraries (npm / PyPI 1.0.7, PowerShell 1.0.1) keep working with this extension
  (checked with `tools/repro/compat/`, including the date dialogs).
- The new libraries talk to older extensions: the `hello` handshake is one-way and harmless there.

## Before you release

- Register the PyPI trusted publisher for `publish-python.yml` (EPIC-001).
- Pick the versions (extension, npm, PyPI, PowerShell file) and update `CHANGELOG`/README as you prefer.
- Not tested in this roadmap: PowerShell 7 as the runner, Python 3.9 at runtime, VS Code 1.74 itself.
