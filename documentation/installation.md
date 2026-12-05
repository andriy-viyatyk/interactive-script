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
| `.ts` | Node.js and globally installed `ts-node` (`npm install -g ts-node typescript`) | `node --version`, `ts-node --version` |
| `.ps1` | PowerShell 7 | `pwsh --version` |
| `.py` | Python 3.9 or later | `python --version` |

The Microsoft Python extension (`ms-python.python`) is optional. When installed, Interactive Script uses its selected
interpreter by default. To choose a different executable, set `interactiveScript.pythonPathSource` to `manual` and
set `interactiveScript.manualPythonPath` to its path. Without the Python extension, the manual path setting is used;
its default is `python`. See [settings](settings.md) for Python path and argument settings.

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
