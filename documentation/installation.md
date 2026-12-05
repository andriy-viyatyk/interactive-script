# Installation

<div style="text-align: right;">
    <a href="documentation.md">Back to Documentation Home</a>
</div>

---

## Install the extension

In VS Code, open **Extensions**, search for **Interactive Script**, and install it. VS Code 1.74 or later is required.
After changing `PATH`, restart VS Code so the extension host can find the updated executables.

## Install language runtimes

Install the runtime for each language you plan to run, and make sure its command is available on `PATH`:

| Script | Requirement | Check |
|---|---|---|
| `.js` | Node.js | `node --version` |
| `.ts` | Node.js; local or global `ts-node`, or Node.js with built-in TypeScript type stripping | `node --version`, `ts-node --version` |
| `.ps1` | PowerShell 7 (`pwsh`); Windows PowerShell (`powershell.exe`) is the Windows fallback | `pwsh --version` |
| `.py` | Python 3.9 or later | `python --version` |

TypeScript runner order is project-local `ts-node` searched up from the script to its containing workspace, then `ts-node`
on `PATH`, then Node.js native type stripping when Node is 22.18+, 23.6+ or newer. Native stripping supports erasable
TypeScript syntax, ignores `tsconfig.json`, and may require explicit import extensions; it does not support every
feature handled by ts-node. `tsNodeArgs` apply only to ts-node and `nodeArgs` only to Node. `NODE_OPTIONS` or `nodeArgs`
can disable type stripping, and selection does not guarantee every script will run. ts-node itself requires Node.
With native Node, the currently published `interactive-script-js` 1.0.7 must be imported as
`import pkg from "interactive-script-js"; const ui = pkg.default;`. The build in this repository supports
`import ui from "interactive-script-js"` directly.
Node also prints a `MODULE_TYPELESS_PACKAGE_JSON` warning for a `.ts` file with `import` syntax unless the nearest
`package.json` has `"type": "module"`.
Restart VS Code after changing `PATH`. PowerShell prefers `pwsh`, then uses `powershell.exe` on Windows.

The Microsoft Python extension (`ms-python.python`) is optional. Interactive Script first asks its resource-specific
environment API for the selected interpreter, then preserves the extension's execution command and all prefix
arguments, and finally falls back to `manualPythonPath` (default `python`). Setting `pythonPathSource` to `manual`
bypasses the extension. See [settings](settings.md) for Python path and argument settings.

By default (`workingDirectory: workspace`), scripts run in their containing workspace folder; scripts outside a
workspace use their own folder. `workingDirectory: file` always uses the script's folder.

On Windows, legacy `.cmd` and `.bat` runtimes use a restricted explicit command wrapper. Arguments containing `%`, `!`,
quotes, control characters, cmd metacharacters, or unsafe trailing backslashes are refused; install a real executable
or a resolvable ts-node package when those values are needed.

## Install the script library

Interactive features require the matching client library or module. Install it in the project or environment used by
your script:

- JavaScript or TypeScript: run `npm install interactive-script-js` in the project.
- Python: using the selected interpreter, run `python -m pip install interactive-script-py` (replace `python` with
  the selected executable when needed). The package requires Python 3.9 or later and has no runtime dependencies.
- PowerShell: copy `interactive-script-ps.ps1` into your project and dot-source it from the script, for example:
  `. './interactive-script-ps.ps1'`.

See [compatibility](compatibility.md) for the published extension and library pairings.

---

<div style="text-align: right;">
    <a href="documentation.md">Back to Documentation Home</a>
</div>
