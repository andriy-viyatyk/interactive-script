<div style="text-align: right;">
    <a href="documentation.md">Back to Documentation Home</a>
</div>

---

## Interactive Script Settings

### `interactiveScript.agentAccess`
- **Type**: `boolean`
- **Default**: `true`
- **Scope**: user settings only (a workspace cannot change it)
- **Description**: Allows AI agents, boards and other extensions to use the Script UI panel through the
  `interactiveScript.call` command. When `false`, every call is refused. See [Agent and Board Access](agent-access.md).

### `interactiveScript.workingDirectory`
- **Type**: `string`
- **Default**: `workspace`
- **Description**: Specifies the working directory for script execution.
    - `workspace`: Uses the VS Code workspace folder containing the script. Scripts outside a workspace use their own directory.
    - `file`: Always uses the directory of the currently running script.

### `interactiveScript.pythonPathSource`
- **Type**: `string`
- **Default**: `extension`
- **Description**: Determines how the Python executable path is resolved.
    - `extension`: Uses the Python extension environment API, then its execution command (including all prefix arguments), then `manualPythonPath` / `python`.
    - `manual`: Bypasses the Python extension and uses `manualPythonPath` (or `python`).

### `interactiveScript.manualPythonPath`
- **Type**: `string`
- **Default**: `python`
- **Description**: Manually specifies the full path to the Python executable. This path is used when 'Python Path Source' is set to 'manual', or as a fallback if the Python extension (ms-python.python) is not found or fails to provide a path.

### `interactiveScript.nodeArgs`
- **Type**: `array` of `string`
- **Default**: `[]`
- **Description**: Additional arguments for Node running `.js` scripts or `.ts` scripts selected for native type stripping. Not passed to ts-node. E.g., `["--inspect", "--no-warnings"]`

### `interactiveScript.tsNodeArgs`
- **Type**: `array` of `string`
- **Default**: `[]`
- **Description**: Additional arguments for local or PATH ts-node only. Not passed to native Node. E.g., `["--transpile-only"]`

### `interactiveScript.pythonArgs`
- **Type**: `array` of `string`
- **Default**: `[]`
- **Description**: Additional arguments after the selected Python command prefix and before the script. E.g., `["-u", "-OO"]`

### `interactiveScript.powershellArgs`
- **Type**: `array` of `string`
- **Default**: `["-ExecutionPolicy", "Bypass"]`
- **Description**: Additional arguments for `pwsh`, or Windows `powershell.exe` when `pwsh` is absent. E.g., `["-NoLogo", "-ExecutionPolicy", "Bypass"]`

TypeScript runner order is project-local ts-node, PATH ts-node, then Node's native type stripping on Node 22.18+,
23.6+ or newer. Native stripping handles erasable syntax, ignores `tsconfig.json`, may require explicit import
extensions, and does not cover all TypeScript features. ts-node requires Node. Restart VS Code after PATH changes.
`nodeArgs` or `NODE_OPTIONS` can disable native type stripping, so runner selection does not guarantee every script
will run. On Windows, legacy `.cmd` / `.bat` launches refuse arguments with cmd expansion or metacharacters; use a
resolvable package entry or a real executable for those paths and arguments.

---

<div style="text-align: right;">
    <a href="documentation.md">Back to Documentation Home</a>
</div>
