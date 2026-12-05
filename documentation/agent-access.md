<div style="text-align: right;">
    <a href="documentation.md">Back to Documentation Home</a>
</div>

---

# Agent and Board Access

AI agents and other extensions can use the **Script UI** panel through one VS Code command,
`interactiveScript.call`. An agent can write log lines, ask you a question in a dialog, read what the panel shows, run
or stop a script from your workspace, and open data in the grid editor. Boards in
[Persephone Boards for VS Code](https://github.com/andriy-viyatyk/vscode-persephone-boards) can use the panel as
their log and dialog surface the same way.

The command follows the [ai-vision](https://github.com/andriy-viyatyk/ai-vision) conventions used by Persephone and
Persephone Boards: one `call(path, args)` entry point over a small tree, where every node explains itself with
`$help`.

## What an agent can do

| Area | What it does |
|---|---|
| `panel` | `show()`, `push(entries)` (log lines, text blocks, progress bars, grids, dialogs), `read()`, `entries()`, `state`, `clear()`, `dialogResult(id)` |
| `scripts` | `run(file, { separate })`, `stop(file?)`, `list` |
| `grid` | `open(file)` for a `.json` / `.csv` file, `show(rows, { title })` for data in a new unsaved grid |
| `guides` | `guides["overview"]` and `guides["entries"]`: the short guide agents read first |

Entries for `panel.push` use the same JSON commands that scripts send (see the [API Reference](api.md)): a plain
string is a log line, and an object looks like `{ "command": "log.info", "data": "Build finished" }`.

## What an agent cannot do

- **Answer dialogs.** A dialog pushed by an agent, or shown by a script, waits for your click. The agent only reads
  the answer afterwards. A push that contains a dialog brings the Script UI panel into view.
- **Run anything outside your workspace.** `scripts.run` accepts only `.js`, `.ts`, `.py` and `.ps1` files inside an
  open workspace folder (links that point outside are refused) and starts them exactly like the **Run** button, without
  command-line arguments. `grid.open` accepts only `.json` and `.csv` files inside the workspace.
- **Change your files.** A script runs as saved on disk: if its editor has unsaved changes, they are not saved for you
  and the result says `unsavedChanges: true`. `grid.show` opens an untitled document that is written to disk only if
  you save it.
- **Work in an untrusted workspace.** In Restricted Mode an installed Interactive Script is not activated, so the
  command does not exist; wherever it is active in an untrusted workspace, everything except reading is refused.

A script started by an agent shows in the same panel as your own runs, with a first line
`Started by an agent: <file>`, and you can stop it with the **Stop** button as usual.

## Turning it off

Agent access is on by default. Set [`interactiveScript.agentAccess`](settings.md#interactivescriptagentaccess) to
`false` in your user settings to refuse every call. The setting is user-level only, so a workspace cannot turn it back
on.

## Calling it

From an extension or an extension-host script:

```js
const result = await vscode.commands.executeCommand(
    "interactiveScript.call", "panel.push", [["Hello from an agent", { command: "log.success", data: "Done" }]]);
// { path: "panel.push", result: { entryIds: [...], dialogIds: [] } }
```

The arguments are a path and an `args` array (a method with no parameters still needs `[]`), or one object
`{ path, args?, value?, maxLength? }`. Calling with no arguments returns the overview. The command always resolves to
a plain object `{ path, result?, error?, code?, hint?, ... }`: check `error` (with `code`, for example `disabled`,
`restricted`, `outside-workspace`, `busy` or `invalid-input`) before using `result`. Arguments may be up to 100,000
bytes of JSON; long results are cut at 20,000 characters unless `maxLength` asks for more (up to 100,000).

Asking a question and reading the answer:

```js
const pushed = await vscode.commands.executeCommand("interactiveScript.call", "panel.push",
    [[{ command: "input.confirm", data: { message: "Deploy now?", buttons: ["No", "Yes"] } }]]);
const id = pushed.result.dialogIds[0];
// later, or wait up to 25 seconds for the user's click:
const answer = await vscode.commands.executeCommand("interactiveScript.call", "panel.dialogResult", [id, 25]);
// { result: { answered: true, result: { ..., result: "Yes" } } }  or  { result: { answered: false } }
```

From the Persephone Boards agent tree (`persephone-vscode`), use its `commands` node:
`commands.execute("interactiveScript.call", "scripts.run", ["demo/index.ts"])`. From a board that was granted
`appScripting`:

```js
await persephone.call("commands.execute", { args: ["interactiveScript.call", "panel.push", [["Hello from a board"]]] });
```

---

<div style="text-align: right;">
    <a href="documentation.md">Back to Documentation Home</a>
</div>
