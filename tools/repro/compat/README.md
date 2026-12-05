# Old-library compatibility check

Scripts written for the **published** libraries (npm `interactive-script-js` 1.0.7, PyPI `interactive-script-py`
1.0.7, PowerShell file 1.0.1). They must keep working against the current extension.

Install the published copies into the gitignored `tools/repro/.compat/` once:

```bash
cd tools/repro/.compat   # create it first
echo '{"name":"compat","private":true}' > package.json
npm install interactive-script-js@1.0.7
python -m pip install --target py interactive-script-py==1.0.7 python-dateutil
git -C ../../.. show 3a35ce8:powershell_demo/interactive-script-ps.ps1 > interactive-script-ps-1.0.1.ps1
# pre-EPIC-003 file (same API as 1.0.1 plus the EPIC-001 fixes), the baseline for ps-parity.mjs
git -C ../../.. show 211be90:powershell_demo/interactive-script-ps.ps1 > interactive-script-ps-head.ps1
```

(1.0.7 of the Python package imports `dateutil` without declaring it, review bug 4, hence `python-dateutil`.)

Run each through the real host code (`npm run compile` first), answering dialogs with `ok` in the `REPLY` environment variable:

```bash
REPLY=ok node tools/repro/e2e.js tools/repro/compat/compat-js.js
REPLY=ok node tools/repro/e2e.js tools/repro/compat/compat-py.py
REPLY=ok node tools/repro/e2e.js tools/repro/compat/compat-ps.ps1
```

Each ends with a `compat … done` log line and `exit code 0`. Also run them in the test instance.

`e2e.js` accepts exactly a script path and an optional positive integer timeout in milliseconds. It rejects missing or
extra arguments and invalid timeouts with usage on stderr and exit code 2; timeout prints `TIMEOUT`, stops the running
fixture and exits 1. Exit code 0 means the harness observed `script.stop`, not that the child process exited
successfully; inspect the completion marker and reported exit code. The harness does not pass script arguments.
Fixtures that need input should read environment variables such as `REPLY` (or `HELLO_MODE`) instead.

## PowerShell wire parity

`node tools/repro/ps-parity/ps-parity.mjs` runs `ps-parity/all-members.ps1` (every pre-epic `$ui` member) against
`interactive-script-ps-head.ps1` and the current `powershell_demo/interactive-script-ps.ps1` and compares the emitted
commands (key order and `commandId` ignored). The parity script drops `hello` from both streams before comparing;
the old file never sends one. The only expected API difference is a single checkbox item, which the old file sent as
a bare object and the current one sends as a one-element array. `ps-parity.mjs` reports that one as expected and exits 0;
any other difference, or a failing PowerShell run, exits 1 (CI runs it).
