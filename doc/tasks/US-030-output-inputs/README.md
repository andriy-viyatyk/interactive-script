# US-030: Dialog and inline inputs

## Goal

Implement the non-grid Script UI inputs for [EPIC-009](../../epics/EPIC-009.md), building on [US-029](../US-029-output-view-core/README.md). Address [webview review B14 and B21](../../reviews/webview.md) and [migration §4.3 and §4.7](../../reviews/webview-migration.md). The isolated-instance checks below reproduce B14 and B21; `tools/repro-webview/06-bundle-sizes.mjs` measures the bundle impact. Preserve the protocol and published clients. No React or other UI framework in new code, unit tests, test framework or commits.

## Background

US-029's `webview-ui/src/views/output/OutputModel.ts` holds per-command-ID UI state. `entry-types.ts` defines `EntryView` and `EntryContext`: `sendReply` posts an already-constructed message, `replayMessage` posts a response, `updateEntry` replaces an existing ID, `getState` / `setState` survive recycling, and `rowHeightChanged` requests measurement. `entry-factories.ts` registers temporary input factories in `entryFactories`. `EntryHost` owns the `[data-output-entry]` root and sets `data-command` and `data-command-id`. `OutputListView` mounts only rendered entries, remounts recycled rows and follows the output for one second after each append. `main.ts` already imports `handleVSCodeDoubleFocus.ts`; retain it.

Current behavior lives in `webview-ui/src/components/OutputView/Commands/CommandButtonsView.tsx`, `CommandConfirmView.tsx`, `CommandTextInput.tsx`, `CommandCheckboxesView.tsx`, `CommandRadioboxesView.tsx`, `CommandDateInputView.tsx`, `CommandInlineConfirmView.tsx`, `CommandInlineTextView.tsx`, `CommandInlineDateView.tsx`, `CommandSelectView.tsx`, `CommandFileOpenView.tsx`, and `OutputDialog/OutputDialog{,Header,Buttons}.tsx`. `shared/commands/input-*.ts`, `inline-*.ts`, and `file-show*.ts` define the unchanged wire messages. `OutputDialogButtons` treats a leading `!` on a string or its first styled text part as value-required; it strips the marker from the visible label and reply, preserves styling, and disables only marked buttons when the value is missing. Empty button arrays use defaults. Answered controls are disabled and the selected button carries a check mark. There is no general Escape-to-cancel handler today.

Browse is a separate `file.open`, `file.openFolder`, or `file.save` request through `components/responseHandler.ts`, not the answer to the original `file.show*` message. `src/utils/common-commands.ts` opens VS Code's chooser, returns `fsPath` values (empty array/string on cancel), and handles `file.exists`. JS, Python and PowerShell demos exercise custom buttons, styles and presets. `tools/dev-instance/script-ui.mjs` currently identifies dialogs and choices through React classes and SVGs; US-029 supplies the new DOM contract.

Date compatibility, for both date commands: current JS and npm 1.0.7 (`tools/repro/.compat/node_modules/interactive-script-js/dist/interactive-script-js/index.js` and `src/utils.js`) send the supplied `result` unchanged through `JSON.stringify` (a `Date` becomes a UTC ISO string; a supplied string remains a string), and parse a truthy reply `result` with `new Date`. Current Python serializes `date` with `isoformat()` (`YYYY-MM-DD`) and parses the ISO reply with `datetime.fromisoformat`, converts it to local time and takes `.date()`. Current PowerShell and `tools/repro/.compat/interactive-script-ps-1.0.1.ps1` parse a supplied string or accept a DateTime, send `result` as `ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')`, and convert UTC DateTime replies or parsed `RoundtripKind` strings to local time. Local-midnight ISO replies preserve these clients' expectations. The published PyPI 1.0.7 copy (`tools/repro/.compat/py/interactive_script_py/commands/input_date.py`, read by Claude because the Codex sandbox cannot) sends `date.isoformat()` through `command.py` and parses the reply with `datetime.fromisoformat`, converts it to local time with `dateutil.tz` and takes `.date()`: the same contract as the current library. No protocol or library changes are planned.

## Implementation plan

- [x] Add `webview-ui/src/views/output/DialogFrame.ts` and `dialog.css`. Build on `webview-ui/src/views/output/EntryFrame.ts` for the normal/inline frame (active while open, inactive when answered) and its header helper for titles; do not duplicate frame or header CSS. Put only dialog-specific parts such as the buttons row, required hint and answered check mark in `dialog.css`. Use `ui/ui-text.ts`, `ui/button.ts` and kit icons. Preserve title/message formatting, layouts, `bodyStyles` for buttons/checkboxes/radios, ordering, required hints and selected-button check. Apply protocol-provided styles as today; application colors use theme tokens. Parse and remove the `!` from plain and styled `UiText` without mutating the command; use `uiTextToString` for returned labels. Default `input.buttons` to `Proceed`, confirms to `No`, `Yes`, and value inputs to `!Proceed`; absent or empty button lists use defaults. Unmarked Cancel remains usable when a value is missing. Copy the current message and data on answer, update the same entry and call `context.replayMessage` exactly once, preserving ID and other fields.

  ```ts
  // Before: OutputDialogButtons.tsx
  disabled={Boolean(resultButton) || (required && button.required)}
  // After: DialogFrame.ts, after stripping the leading !
  button.disabled = answered || (valueMissing && button.requiresValue);
  ```

- [x] Register `input.buttons`, `input.confirm`, `input.text`, `input.checkboxes`, `input.radioboxes`, `input.date`, `inline.confirm`, `inline.text`, `inline.date`, `inline.select`, `file.showOpen`, `file.showOpenFolder`, `file.showSave` in the `entryFactories` map in `webview-ui/src/views/output/entry-factories.ts`, replacing only their US-029 placeholders. Keep `input.grid` and `input.selectRecord` placeholders for US-031. Create `DialogEntryView.ts`, `InlineEntryView.ts`, `FileEntryView.ts` and `DateEntryView.ts` there, factoring helpers as useful. Implement `mount`, same-ID `update` and `dispose`; dispose listeners and popovers, call `rowHeightChanged()` on content/layout changes, and do not retain recycled DOM references. Store text, choices, date, option, file text and error in per-entry model state, initialized from message data once and saved on every edit. Restore on remount; synchronize answered state on replacement without losing pending edits. Clear frees state through US-029. Guard against duplicate submits and late browse/validation responses after disposal, clear, answer or rebind.

  | Command | Initial state and reply fields, in addition to copied message data |
  |---|---|
  | `input.buttons`, `input.confirm`, `inline.confirm` | Chosen button in `result`; confirms render `message`, dialog confirm also renders `title`. |
  | `input.text`, `inline.text` | Initial `result` or empty; reply text in `result` and `resultButton`. Dialog supports newlines; inline is single-line and has its clear action. |
  | `input.checkboxes` | Initial `items[].checked`; reply updated `items`, `result` array of checked labels in order, and `resultButton`. |
  | `input.radioboxes` | Initial `result`; reply selected label string and `resultButton`. |
  | `input.date`, `inline.date` | Initial `result`; reply local midnight ISO or undefined, and `resultButton`. |
  | `inline.select` | Initial `result`; reply the original selected string or object and `resultButton`, not its label or index. |
  | `file.showOpen`, `file.showOpenFolder` | Initial `result` array rendered as trimmed newline-separated paths; reply trimmed nonempty paths as an array and `resultButton`. |
  | `file.showSave` | Initial `result` string; reply trimmed string and `resultButton`. |

  ```ts
  // Before: CommandCheckboxesView.tsx
  result: item.data?.items.filter(i => i.checked).map(i => uiTextToString(i.label))
  // After: DialogEntryView.ts, from model-backed current items
  result: items.filter(i => i.checked).map(i => uiTextToString(i.label))
  ```

- [x] Use `ui/text-area.ts` for multiline dialog text and multiple paths, `ui/text-field.ts` for single-line text/path, `ui/checkbox.ts` and `ui/radio.ts` for native choices, and `ui/combo-select.ts` / `ui/popover.ts` for select; use kit spinner for pending feedback if needed. Extend checkbox and radio options to render `UiText` labels without breaking string callers; add `ui/date-field.ts` and CSS for the missing native date control. Extend combo-select as needed to map stable option indices to original objects, handle duplicate labels, reject free text, restore selection and support keyboard navigation. `labelKey` defaults to `label`, strings display themselves, and selection returns the original option. Dispose kit children on unmount. Use named av-grid imports only and never change av-grid; record gaps in `doc/roadmap.md` under “av-grid asks”. No hardcoded colors.

- [x] In `FileEntryView.ts`, use `commands.fileOpen`, `fileOpenFolder`, `fileSave` and `responseHandler.sendRequest` as the existing view does. Pass label, filters, `canSelectMany` and current paths where the current command does; browse cancellation clears text as today. Before any open/folder answer, request `commands.fileExists` for each trimmed path; show the first `File not found: …` / `Folder not found: …`, clear error on edit, and do not answer on failure. Save does not check existence. Respect `canSelectMany` for multiline. Preserve spaces and non-ASCII paths; never construct shell commands. Preserve validation and results even for Cancel.

  ```ts
  // Before: CommandFileOpenView.tsx
  const response = await responseHandler.sendRequest(commands.fileOpen(options));
  setTextProxy(trimResult(response.data?.result));
  // After: FileEntryView.ts, same host round trip with lifetime guard
  const response = await responseHandler.sendRequest(commands.fileOpen(options));
  if (isCurrentOpenEntry()) saveText(trimResult(response.data?.result));
  ```

- [x] Implement both date views with `ui/date-field.ts` (`<input type="date">`). In `webview-ui/src/theme.css`, set `color-scheme` from VS Code theme-kind selectors for dark, light and high contrast, including high-contrast light if supported. Validate and parse date-only `YYYY-MM-DD` presets as local calendar components; parse ISO timestamps as instants and display their local year/month/day. Never use `valueAsDate`, UTC slicing, or `new Date('YYYY-MM-DD')` for date-only presets. Empty/invalid values stay empty. Reply with local midnight constructed from selected components and `toISOString()`; undefined stays undefined on an unmarked cancel. This is the settled B14 decision, with no protocol change.

  ```ts
  // Before: validDateOrNull(result) uses new Date(result)
  // After: date-only is local; timestamps retain instant semantics
  const date = /^\d{4}-\d{2}-\d{2}$/.test(result)
      ? new Date(year, month - 1, day) : new Date(result);
  // Reply: new Date(year, month - 1, day).toISOString()
  ```

  If Chromium's picker does not open in a VS Code webview, use a small keyboard-accessible month grid in `webview-ui/src/ui/`, record the observed failure, and retain the same date and reply contract.

- [x] Establish deterministic focus on arrival of a new unanswered entry: text/date/select/file focuses its editable field, checkboxes/radios the first enabled choice, and buttons/confirm the first enabled answer button. `OutputListView` mounts only rendered entries and remounts them on scroll; its one-second follow window after each append brings an arriving dialog on screen. Use `context.getState("focused", false)` / `context.setState("focused", true)` as a per-entry model flag, setting it when focus is first given to a connected current control. A remount or update must not steal focus; answered entries never receive initial focus. Tab follows visible controls then buttons, with native radio grouping. Enter in a single-line text or file field submits the first enabled marked (`!`) button, or first enabled button when none is marked; an unavailable required default does not submit a different button. Multiline Enter inserts a newline; an open select popup consumes Enter for selection. Escape closes a native picker/popover as today and otherwise leaves the dialog open; do not add Escape-to-answer. Preserve `handleVSCodeDoubleFocus.ts` and focus restoration. Do not install a document-wide `contextmenu` handler; text controls retain Chromium's native menu (B21).

- [x] `EntryHost` owns `[data-output-entry]` and its `data-command` / `data-command-id`; each input view sets `data-entry-state="open|answered"` on its own root inside the host and provides `[data-entry-buttons]` containing actual answer buttons. Add `data-input-role="text|date|checkbox|radio|select|browse"` on native controls, accessible labels and `data-selected="true"` on the chosen answer. Use native `.checked` for choices. Update `tools/dev-instance/script-ui.mjs` to find the latest open mounted entry via `[data-output-entry] [data-entry-state]`, also tolerating state on the host itself (`[data-output-entry][data-entry-state]`); wait for it, find unique visible labels, use native checked state, retain CDP text insertion, and verify the answer settles by ID/state, including recycling. Preserve `--separate`, timeout, ambiguity errors and the existing `--record` path for US-031. Add validated `--date YYYY-MM-DD`, set the native value with input/change events and verify it before clicking; reject invalid dates and incompatible input options. Update usage in `tools/dev-instance/index.mjs`, contract/examples in `tools/dev-instance/README.md`, and the command list in `doc/agents-common.md`.

  ```js
  // Before: React class and SVG shape
  item.querySelector('.checkboxes-container button svg path')
  // After: contract and native state
  item.querySelector('[data-input-role="checkbox"]').checked
  ```

## Concerns

- Virtualization and asynchronous host responses race with edits, answer, clear and row reuse. Bind state and response guards to command ID and lifetime; verify an offscreen edit survives remount and stale responses cannot overwrite another entry.
- Native picker availability, locale and theme need real webview verification. The month-grid fallback is conditional on an observed failure. Test date-only and timestamp presets west of UTC, empty/invalid dates and cancellation.
- `datetime.fromisoformat` accepts the `Z` suffix only on Python ≥ 3.11 (published 1.0.7 and current); this is unchanged by US-030, which keeps the reply format. Full compat coverage including grids belongs to US-031.
- `answer --record` depends on the still-temporary grid inputs and will be ported in US-031. Duplicate labels and complex select objects need stable identity independent of primitive combo values. No design decisions remain open.

## Acceptance criteria

Claude runs the checks below; Codex does not run builds or processes. Record results and failures during implementation.

- [ ] Run `npm run compile`, `cd webview-ui && npm run build`, and `npm run lint` in `webview-ui`. Run `node tools/repro-webview/06-bundle-sizes.mjs` after build and record Script UI startup and total sizes against EPIC-009 and US-029 baselines.
- [ ] In the isolated Windows VS Code instance, run every in-scope dialog, inline and file.show demo in `demo/components/ui.dialog.*`, `ui.inline.*`, `ui.file.show*`, `python_demo/components/ui_dialog_*`, `ui_inline_*`, `file_show_*`, and `powershell_demo/components/dialog_*`, `inline_*`, `file_show*`; grid and select-record demos are US-031. Answer every prompt with `node tools/dev-instance/index.mjs answer ...`, using `--button`, `--text`, repeated `--check`, `--radio`, `--date` as appropriate. Exercise custom/default buttons, disabled required and unmarked Cancel, initial values, styled text, 100 choices, `bodyStyles`, object `labelKey`, and multiline text/paths. Exercise actual browse/open/folder/save dialogs, cancellation, filters, multiple paths, nonexistent paths and paths containing spaces/non-ASCII. Verify script results, `resultButton`, answered controls and selected mark, including separate panels and recycled entries. Use local libraries as described in `doc/agents-common.md`.
- [ ] Use real keyboard input (CDP key/type or physical keyboard), not just `answer`, for each dialog: initial focus, Tab and Shift+Tab order, single-line Enter and required default, multiline newline, select popup, Escape, native date picker and focus restoration after VS Code refocus. Right-click text inputs and verify the native menu (B21). Scroll edited entries out of view and back, check saved state and exactly one answer; test clear/reuse and delayed browse/validation.
- [ ] West of UTC (e.g. start the instance with `TZ=America/Los_Angeles` where effective, or use a verified OS timezone), exercise both date commands with `2023-01-01`, an ISO timestamp preset, picked and empty dates; inspect displayed day, actual local-midnight ISO reply and each client's parsed local date (B14). Run date cases with current JS, Python and PowerShell and published npm/PyPI 1.0.7 and PowerShell 1.0.1 copies using `tools/repro/compat/README.md`. Verify the effective timezone rather than assuming VS Code honors `TZ`.
- [ ] Use agent `panel.push` to send a confirm, answer it, and verify `dialogResult(id)` returns the chosen result. Check Dark+, Light+ and High Contrast, including date picker, focus indicators, disabled/answered controls and native menu. Stop the isolated instance when finished.

## Files changed

- New `webview-ui/src/views/output/DialogFrame.ts`, `DialogEntryView.ts`, `InlineEntryView.ts`, `FileEntryView.ts`, `DateEntryView.ts`, `dialog.css` and small helpers as needed; update `entry-factories.ts` to replace the 13 placeholders.
- `webview-ui/src/ui/date-field.ts` and `date-field.css` for the missing native control; `checkbox.ts`, `radio.ts` for styled labels and `combo-select.ts` for option identity/keyboard behavior as needed; `webview-ui/src/theme.css` for native color scheme. A month-grid kit control is conditional on a confirmed picker failure.
- `tools/dev-instance/script-ui.mjs`, `index.mjs`, `README.md`; `doc/agents-common.md` command list. If needed, record an av-grid gap in `doc/roadmap.md`.
- **No changes:** `shared/`, protocol version, host `src/`, `interactive-script-js/`, `interactive-script-py/`, `powershell_demo/interactive-script-ps.ps1`, published compat copies, demos, `handleVSCodeDoubleFocus.ts`, av-grid, React views and dependencies (removed in US-032), US-029 model contract and `EntryFrame.ts`. No unit tests, test framework or commit.


## Implementation notes

- Date inputs use the settled native `<input type="date">` design; the conditional month-grid fallback was not added because picker failure could not be observed under this task's no-build/no-instance constraint.
- The existing `ComboSelect` supports keyboard navigation and rejects unmatched free text; `InlineEntryView` assigns unique option indices and replies with the original option value.
- Builds, lint, demos, bundle measurements, keyboard/theme checks and the isolated-instance acceptance checks remain for Claude to run as specified.

## Verification (Claude, 2026-12-06)

Fixes made during verification:
- Entries called `context.getState(commandId, key, …)`: the context is already bound to its entry (US-029), so 30 type
  errors; the first argument was removed. Two smaller type errors and an unused import.
- `EntryHost.update` skips the view when the message object is unchanged. The list re-renders every visible row on each
  append, and `DialogEntryView.update` rebuilt its body every time, so a dialog lost its focus and caret whenever output
  arrived (the dev-instance `answer --text` failed intermittently because of it).
- `renderUiText` accepts `null` (Python and PowerShell send unset fields as `null`): `inline.date` from Python showed the
  error fallback ("e is not iterable").
- `theme.css` sets `color-scheme` on `<html>` too: Chromium's date picker popup follows the root element and was light in
  dark themes.
- Tooling: `answer --select <label>` for `inline.select` (types the label, picks the first match, blurs and checks the
  shown label); the low-level `key Enter` sends a `keyDown` with `\r`, so a focused button activates (a `rawKeyDown`
  never produced the click); `Tab` / `Space` key codes.

Checks:
- Build, lint (0 errors), every `ci.yml` step except the installs: pass. Bundle: Script UI 93.9 KB gz (US-029: 82.4),
  grid editor 89.1 KB, entry 4.6 KB, all assets 102.7 KB gz in 7 files. `09-long-log.mjs`: `LAST LINE` after 2.2–2.3 s,
  largest frame gap 19–29 ms.
- Demos driven to `exit code 0`, every dialog answered with `answer` (a scratch driver reads the open dialog through the
  `data-*` contract and picks the options): JS `demo/index.ts` (buttons, confirms, text); Python `demo.py` (non-ASCII
  text) and the components `ui_dialog_buttons` (100 buttons), `ui_dialog_confirm`, `ui_dialog_checkboxes`,
  `ui_dialog_radioboxes`, `ui_dialog_text_input`, `ui_dialog_date_input`, `ui_inline_confirm`, `ui_inline_text_input`,
  `ui_inline_date_input`, `ui_inline_select` (strings, 1,000 objects with `labelKey`, required custom button),
  `file_show_open`, `file_show_open_folder`, `file_show_save` (paths with spaces and `ü`; a wrong path shows
  "File not found" and is not answered); PowerShell `dialog_buttons`, `dialog_confirm`, `dialog_checkboxes`,
  `dialog_radioboxes`, `dialog_textInput`, `dialog_dateInput`, `inline_confirm`, `inline_textInput`, `inline_dateInput`,
  `inline_select`, `file_showOpen`, `file_showOpenFolder`, `file_showSave`. The JS component demos cannot run under
  Node's native TypeScript (existing backlog item); the current JS library's date path was run from a scratch script
  (2024-02-29 round trip).
- Real keyboard (CDP mouse and key input): click into an inline text field, type, Enter → answered with the text; text
  dialog: type, Tab → focus on Proceed, Enter → answered. Focus restore: field focused, `focusActiveEditorGroup`, then
  `focusPanel` → the field has focus again with its text. Typed text survives the entry being virtualized away
  (300 lines pushed after it) and back.
- Date: Chromium's picker opens inside the webview (no month-grid fallback needed) and follows the theme after the
  `color-scheme` fix. B14: with the panel's timezone overridden to America/Los_Angeles (`Emulation.setTimezoneOverride`;
  Chromium on Windows ignores `TZ`), a `2023-01-01` preset shows 01/01/2023 (the React view showed Dec 31) and replies
  `2023-01-01T08:00:00.000Z` (local midnight), as does a timestamp preset. Old libraries round-trip a preset unchanged:
  PyPI 1.0.7 `date(2020, 1, 1)`, npm 1.0.7 `Wed Jan 01 2020`, PowerShell 1.0.1 `01/01/2020`.
- B21: right-click in a text field shows VS Code's webview menu with Cut / Copy / Paste; no handler of ours prevents it.
- Agent: `panel.push` of confirm, text, checkboxes, radios, date, inline text / date / select / confirm; answered by
  keyboard and `answer`; `dialogResult` returns the text and button. `file.*` dialogs are refused by the agent node by
  design (EPIC-005).
- Compat fixtures (`tools/repro/compat/`): `e2e.js` and the test instance, all three end with "compat … done" and exit
  code 0.
- Themes: Dark Modern, Light+, High Contrast (active / answered frames, disabled buttons, required hints, native date
  field).
