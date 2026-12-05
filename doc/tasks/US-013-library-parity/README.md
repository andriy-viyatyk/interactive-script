# US-013: Library parity; table-driven PowerShell

**Epic:** [EPIC-003](../../epics/EPIC-003.md), task 2. **Source:** [review §2 C and bugs 2–3](../../reviews/extension-and-libs.md), [roadmap phase 3](../../roadmap.md#phase-3--protocol-and-libraries). **Status:** completed 2026-12-05.

## Goal

Reduce duplicated PowerShell command methods while retaining the existing API; add the epic's PowerShell and Python parity features without changing protocol or versions.

## Background

`powershell_demo/interactive-script-ps.ps1` is a single dot-sourced library. Its factories attach ScriptMethods to `$Ui`; they create `New-ViewMessage`, call `Write-UiCommand`, and blocking methods return `Wait-ForResponse`'s **data**, not merely `.result`. The progress object holds state and resends its original ID. E2/bug 2 was fixed by compressed JSON and a terminating newline; E3/bug 3 by UTF-8 without BOM on console input/output and `$OutputEncoding`. Preserve both. `tools/repro/ps-burst.ps1` and `ps-unicode.ps1` exercise these fixes.

Python `ShowNamespace.text_block` currently sends and returns a `TextCommand`; its `TextData` is mutable. JS `src/objects/TextBlock.ts` wraps the sent command, and each `text` or `title` assignment sends that same command ID. Python `response_handler.send` registers a future before sending; `utils.MESSAGE_TYPE_MAPPING` currently has no `ping`, so an unmapped reply is discarded. JS `ui.ping()` awaits the response message. Shared `clear.ts`, `output.ts`, `ping.ts` and `output-text.ts` already define the wire commands: no protocol change is needed.

## Implementation Plan

- [x] In `powershell_demo/interactive-script-ps.ps1`, replace the repeated registration closures with one data table. Each row records member path/name, public signature (names, ordering, types, defaults), command, data builder/default shape, reply mode and return transform. Iterate once, create `$Ui`, and install ScriptMethods bound to each row with independent closures; do not capture the final loop row for every method. Existing underscore names remain root members, and the new members follow the same flat convention (`output_append`, `output_clear`, mirroring how `dialog_confirm` maps to JS `ui.dialog.confirm`); no nested group objects. Use reusable signature/data-builder families where necessary: PowerShell ScriptMethods must retain the old positional binding and coercion, including empty arrays and omission rules. Avoid emitting setup objects on the success stream. Example row format (implementation may use equivalent fields):

  ```powershell
  @{ Path='dialog_confirm'; Command='input.confirm'; Signature='Confirm'; Data='Confirm'; Reply='Data' }
  @{ Path='output_append'; Command='output'; Signature='Message'; Data='Raw'; Reply='None' }
  ```

  A shared dispatcher constructs and writes the message, waits only for reply rows with matching ID and command, and returns the specified result. Use named shape functions for special transformations instead of duplicating command closures. Keep the stateful progress implementation hand-written: its getters/setters and command ID persist across calls. Current PowerShell `show_text` and grid methods are **one-shot**, not stateful objects, and can use the table; there is no existing PowerShell styled-log object to preserve. Do not introduce stateful grid/text/styled-log wrappers merely to table-drive them.

### Existing PowerShell API inventory and table mapping

All signatures below are ordered; optional arguments/defaults and conditional inclusion must match the current file. `response data` means the whole object returned by `Wait-ForResponse`, including `result` and `resultButton` when supplied; it is not a JS-style scalar. `null` means no useful pipeline return. For optional fields preserve existing truthiness/nonempty checks, including explicit false/empty omission, and existing parameter types and mandatory attributes in the source.

| `$Ui` member and parameters | Command; data mapping | Wait / return |
|---|---|---|
| `Log(Message)`, `Text(Message)`, `Info(Message)`, `Warn(Message)`, `Error(Message)`, `Success(Message)` | respectively `log.log`, `log.text`, `log.info`, `log.warn`, `log.error`, `log.success`; raw Message | No / null |
| `dialog_confirm(Message, Title=$null, Buttons=$null)` | `input.confirm`; `{message}`, optional `title`, nonempty `buttons` | Yes / response data |
| `dialog_select_record(Title, Records, Multiple=$false, Buttons=$null)` | `input.selectRecord`; `{records,multiple}`, optional nonempty `title`, `buttons` | Yes / response data |
| `dialog_buttons(Buttons, BodyStyles=$null)` | `input.buttons`; `{buttons}`, optional `bodyStyles` | Yes / response data |
| `dialog_checkboxes(Title, Items, Buttons=$null, BodyStyles=$null)` | `input.checkboxes`; `{title,items}` where each string item becomes `{label}`, optional `buttons`, `bodyStyles` | Yes / response data |
| `dialog_radioboxes(Title, Items, Buttons=$null, BodyStyles=$null)` | `input.radioboxes`; `{title,items}` with strings unchanged, optional `buttons`, `bodyStyles` | Yes / response data |
| `dialog_textInput(Title, Buttons=$null, InitialText=$null)` | `input.text`; `{title}`, optional `buttons`, `result=InitialText` | Yes / response data |
| `dialog_dateInput(Title, Buttons=$null, InitialDate=$null)` | `input.date`; `{title}`, optional `buttons`, parsed UTC ISO `result` | Yes / response data; convert valid result to local DateTime as today |
| `dialog_gridInput(Data)` | `input.grid`; Data hashtable unchanged | Yes / response data |
| `inline_confirm(Message, Buttons=$null)` | `inline.confirm`; `{message}`, optional `buttons` | Yes / response data |
| `inline_dateInput(Title, Buttons=$null, InitialDate=$null)` | `inline.date`; same date shape/conversion as dialog date | Yes / response data; local DateTime as today |
| `inline_textInput(Title, Buttons=$null, InitialText=$null)` | `inline.text`; same text shape as dialog text | Yes / response data |
| `inline_select(Label, Options, LabelKey=$null, Buttons=$null)` | `inline.select`; `{label,options}`, optional `labelKey`, `buttons` | Yes / response data |
| `show_grid(Title=$null, Data)` | `output.grid`; `{data}`, optional nonempty `title` | No / null |
| `show_text(Title, Text)` | `output.text`; `{title,text}` | No / null |
| `show_progress(Label, Max=$null, Value=$null)` | `output.progress`; `{label,max,value,completed:false}` | No / progress object |
| `window_show_grid(Title=$null, Data)` | `window.grid`; same grid shape | No / null |
| `window_show_text(Text, Language=$null)` | `window.text`; `{text}`, optional `language` | No / null |
| `file_open(CanSelectMany=$false, Filters=$null)` | `file.open`; `{}`, optional true `canSelectMany`, nonempty `filters` | Yes / response data |
| `file_openFolder(CanSelectMany=$false)` | `file.openFolder`; `{}`, optional true `canSelectMany` | Yes / response data |
| `file_save(Filters=$null)` | `file.save`; `{}`, optional nonempty `filters` | Yes / response data |
| `file_showOpen(Label, CanSelectMany=$false, Filters=$null, Buttons=$null)` | `file.showOpen`; `{label}`, optional true `canSelectMany`, nonempty `filters`, `buttons` | Yes / response data |
| `file_showOpenFolder(Label, CanSelectMany=$false, Buttons=$null)` | `file.showOpenFolder`; `{label}`, optional true `canSelectMany`, nonempty `buttons` | Yes / response data |
| `file_showSave(Label, Filters=$null, Buttons=$null)` | `file.showSave`; `{label}`, optional nonempty `filters`, `buttons` | Yes / response data |

The returned progress object also retains `GetLabel()`, `GetMax()`, `GetValue()`, `IsCompleted()` (return corresponding values), `UpdateLabel(newLabel)`, `UpdateMax(newMax)`, `UpdateValue(newValue)`, `Complete(completeLabel=$null)` (update and send; no useful return), and `ToString()` (empty string). Preserve its initial send, ID reuse, completion semantics and underlying defaults. The dot-sourced helper functions, including `New-Guid`, `New-ViewMessage(Command, Data, CommandId, IsEvent)`, `Write-UiCommand(Message)`, `Wait-ForResponse(CommandId, ExpectedCommand)` and `New-ProgressObject(InitialLabel, InitialMax, InitialValue, InitialCompleted)`, remain callable with their current behavior; internal `_Add-Ui*` registration helpers need not be public API.

- [x] Add table rows for `$Ui.clear()` → `clear`, no data; `$Ui.output_append(Message)` → `output`, raw string data; `$Ui.output_clear()` → `output.clear`, no data. These do not wait and return null. Distinguish Script UI clear from VS Code's Script UI output channel. Extend all six log methods' `Message` to accept string, a `{text,styles?}` hashtable or PSCustomObject, or an array of strings and such objects; normalize a single object to an array for the shared `UiText` wire shape, preserving strings and arrays, including single-element arrays. Preserve a plain string's existing behavior. Example:

  ```powershell
  # Before
  $Ui.Log('Ready')
  # After: the old call still works
  $Ui.Log(@('Ready ', @{ text='now'; styles=@{ fontWeight='bold' } }))
  $Ui.output_append('Details')
  $Ui.output_clear()
  $Ui.clear()
  ```

- [x] In `interactive-script-py/interactive_script_py/objects/text_block.py`, implement `TextBlock` around the original sent `TextCommand`: getters `text` and `title`; setters mutate its `data` and call `send` with the same command and ID. Preserve the other field on every update, support string and dict inputs, styled titles and `None`, and send exactly once initially. Expose the wrapped command as `command` only if that name does not conflict with old usage: instead provide `raw_command` plus forwarding properties `command`, `commandId`, `isEvent`, `data`, `to_json()` and `init()` to the original command for practical raw-command compatibility; document that exact type identity changes. Export `TextBlock` in `interactive-script-py/interactive_script_py/__init__.py`; update `ui.py` return annotation and wrap `send(text_block(params))`.

  ```python
  # Before: raw = ui.show.text_block({"text": "Starting", "title": "Job"})
  block = ui.show.text_block({"text": "Starting", "title": "Job"})
  block.text = "Finished"
  block.title = "Result"
  raw = block.raw_command  # existing command fields also forwarded
  ```

- [x] Add Python `commands/ping.py` with a `ViewMessage`-compatible ping command, register it in `utils.py` so the response is decoded, and add `async def ping` to `UiNamespace` using `await response_handler.send(...)`. Return the response message as JS does; do not block on fire-and-forget `send`. Preserve correlation, cancellation and EOF behavior of the existing response handler. Before: no `ui.ping`; after: `reply = await ui.ping()`.
- [x] Update `documentation/api.md`, `interactive-script-py/README.md`, and the PowerShell sections in `README.md` and `documentation/overview.md` with real names, shapes, returns and examples. Explicitly document in `documentation/api.md` and the PowerShell section of `README.md` that PowerShell has no console redirection: synchronous stdin is read only while waiting, so callbacks would be delayed. Do not add redirection. Fix any PowerShell 7-only claim where it conflicts with 5.1 support.
- [x] Update `powershell_demo/demo.ps1` and `powershell_demo/components/text.ps1` (add a component if clearer) to exercise plain and styled logs, both object forms, arrays, clear and output channel operations. Update `python_demo/demo.py` and `python_demo/components/ui_show_text_block.py` to show visible text/title changes and await ping. Keep demos interactive and avoid clearing evidence before it can be inspected.
- [x] Keep one copyable dot-sourceable file compatible with Windows PowerShell 5.1 and PowerShell 7, and preserve compressed single-physical-line writes and UTF-8 without BOM. Do not change `.NOTES Version:` or `interactive-script-py/pyproject.toml` or any version. No unit tests or test framework.

## Concerns

PowerShell arrays can be unrolled by the pipeline and single objects can be string-coerced; explicitly preserve JSON array structure and verify escaped embedded newlines stay in one physical line. Check 5.1 and 7 for date parsing differences. Forwarded Python command attributes preserve common usage but cannot preserve `isinstance(block, TextCommand)` identity; document `raw_command` for consumers needing it. `e2e.js` auto-replies only to input/inline commands and reports timeout with exit code zero: inspect output, do not treat exit status as proof, and verify ping against the real host. No unresolved design decisions remain.

## Acceptance Criteria

Claude runs these checks after implementation; Codex cannot spawn the application processes. Build the host first with `npm run compile`. Record commands and observed results, not just exit codes.

- [ ] Run `node tools/repro/e2e.js tools/repro/ps-burst.ps1`; inspect all 300 ordered messages, ordinary output and final success, without merged commands or unprocessed tail. Run with `BUSY=1` as an additional burst check. Run `node tools/repro/e2e.js tools/repro/ps-unicode.ps1` with `REPLY` set to non-ASCII text; verify sent text and returned character codes. On Windows run PowerShell 5.1 (`powershell.exe`; PowerShell 7 is not installed on the verification machine, so 7 is checked by review only); verify no BOM, one physical line per command and correct Unicode in both directions. Use fresh shells or clear the environment variables afterward.
- [ ] Run `node tools/repro/e2e.js <script>` on focused scratch PowerShell and Python parity scripts using the real libraries; inspect `clear`, `output`, `output.clear`, styled data and repeated `output.text` IDs/data. For dialogs set `REPLY` and inspect response data. The harness truncates display and auto-replies only to `input.*`/`inline.*`; inspect raw messages where necessary, and do not use it as proof of ping. Also run relevant `py-unicode-in.py` and `py-unicode-out.py` repros; set `REPLY` for input.
- [ ] Check the pre-epic API: extract `git show 3a35ce8:powershell_demo/interactive-script-ps.ps1` and `git show 3a35ce8:powershell_demo/demo.ps1` into a scratch directory, retaining the old library as a baseline under a different name. Place a copy of the **new** library at the demo's `$PSScriptRoot/interactive-script-ps.ps1`, run the unchanged old demo through the extension, and exercise its dialogs and progress. Compare behavior and response shapes with the baseline where needed; do not accidentally run the old library as the compatibility result. Exercise the inventory's other members and progress getters/setters, including omitted/empty optional values, on both PowerShell versions.
- [ ] Start the isolated test instance with `DEV_INSTANCE=epic3`, `DEV_CDP_PORT=9393`, `DEV_INSPECT_PORT=9394`: `node tools/dev-instance/index.mjs start`. Run `powershell_demo/demo.ps1` and `python_demo/demo.py` in the Script UI; interact with every prompt, verify styled segments and output channel/clear, visible updates to the same text block, and successful awaited ping followed by continued execution. Inspect logs for errors and stop with `node tools/dev-instance/index.mjs stop` using the same environment. Confirm old demo also works there.
- [ ] Confirm all inventory names, parameters, return shapes, Python raw-command compatibility, no redirection, no version changes and no new test framework. Existing scripts keep working; no unintended success-stream output appears.

## Verification (Claude, 2026-12-05)

- **Wire parity (new):** `node tools/repro/ps-parity/ps-parity.mjs` calls every pre-epic `$ui` member (59 commands,
  with dialog replies) under the pre-epic file and the new one and compares the commands. It found two regressions in
  the generated methods, fixed by Claude:
  - `Get-Variable -ValueOnly` returned pipeline-wrapped values, so Windows PowerShell 5.1 serialized every array
    argument (buttons, records, items, grid data, options) as `{"value":[...],"Count":n}`. The generated method now
    reads each parameter directly.
  - `$Row.Reply -eq 'Date'` was true for every reply row (`$true -eq 'Date'` converts the string to a boolean), so
    every dialog result went through date parsing (a date-like text answer would have come back as a `DateTime`).
    Now `'Date' -eq $Row.Reply`.
  After the fixes the streams are identical except one intended change: a single checkbox item is sent as a
  one-element array (the old file sent a bare object).
- Claude also restored the original comment header of the `.ps1` (author, license, links; version unchanged) and the
  original intro and absolute links of `interactive-script-py/README.md` (relative links break on PyPI), and fixed
  `documentation/api.md`, which said JS `ui.show.textBlock()` returns nothing (it returns a `TextBlock`).
- Host repros (`npm run compile`): `ps-burst.ps1` (303 lines, nothing merged or left unprocessed, also `BUSY=1`),
  `ps-unicode.ps1` with a Cyrillic/Latin reply (char codes round-trip), `py-unicode-in.py`, `py-unicode-out.py`;
  `tools/repro/ps-parity/new-members.ps1` emits `clear`, `output`, `output.clear` and styled `UiText` arrays (a plain
  string stays a string); `tools/repro/py-parity.py` (`NO_PING=1` in the harness) shows one `output.text` command ID
  updated twice with the other field kept.
- Test instance (`epic3`, Windows PowerShell 5.1, Python 3.12): `powershell_demo/demo.ps1` (styled segments render,
  grids, window grid, exit 0), `python_demo/demo.py` (all dialogs, exit 0), `tools/repro/py-parity.py` (block
  updated in place, `ping reply: ping`), `python_demo/components/ui_show_text_block.py` (exit 0), and the unchanged
  pre-epic `powershell_demo/demo.ps1` (from `211be90`) next to a copy of the new library file (exit 0). No new
  warnings in `exthost.log`.
- Old libraries: `tools/repro/compat/compat-*.{js,py,ps1}` still exit 0.
- Not verified: PowerShell 7 (not installed).

## Files Changed

Expected implementation: `powershell_demo/interactive-script-ps.ps1`, `powershell_demo/demo.ps1`, `powershell_demo/components/text.ps1` (or a new focused component); `interactive-script-py/interactive_script_py/ui.py`, `__init__.py`, `utils.py`, new `objects/text_block.py` and `commands/ping.py`; `python_demo/demo.py`, `python_demo/components/ui_show_text_block.py`; `documentation/api.md`, `documentation/overview.md`, `README.md`, `interactive-script-py/README.md`. Update this checklist during implementation.

No change: `shared/commands/` and other protocol definitions, host `src/`, webview `webview-ui/`, JS library and its README, existing Python response handler, `documentation/compatibility.md`, repro harness/scripts, `interactive-script-py/pyproject.toml`, version metadata, release tooling. Scratch verification files are not committed. US-014 owns the handshake; US-015 owns console unsubscribe/guard.

## Implementation notes

Implemented the PowerShell data-table dispatcher and parity methods, Python updatable `TextBlock` and awaited `ping`, demo coverage, and API documentation. No PowerShell, Python, or Node checks were run because this sandbox cannot start those processes; the Acceptance Criteria checks are left for Claude. PowerShell 5.1/7 behavior and serialization still need runtime confirmation.
