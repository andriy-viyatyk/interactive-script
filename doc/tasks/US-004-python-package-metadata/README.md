# US-004: Python package installs and declares itself correctly

## Goal

Make the Python package install and import without undeclared dependencies, correctly declare Python support and its ISC license, and preserve date input behavior. This is part of [EPIC-001](../../epics/EPIC-001.md), whose decisions bind this task.

## Background

Roadmap E4 and E18 correspond to [review bugs 4 and 18](../../reviews/extension-and-libs.md); section 3's PyPI metadata finding is also in scope. `interactive-script-py/pyproject.toml` declares no dependencies, yet importing `interactive_script_py` reaches `commands/input_date.py` and imports `dateutil`. The license points to nonexistent `ISC`; the existing `interactive-script-py/LICENSE` contains the ISC license. The advertised `>=3.7` is too low for built-in generic annotations. The epic selects Python >=3.9, no dateutil, and retains version `1.0.7` until the final release.

Both `input.date` and `inline.date` use `DateInputData.init`. Their webview components send `date.toISOString()` (a UTC timestamp ending in `Z`); the host forwards the message as JSON on stdin without changing that value. Python before 3.11 does not accept the `Z` suffix in `datetime.fromisoformat`. The initializer converts the resulting instant to a local date, returns `None` for empty or invalid strings, and passes non-string values through. Preserve these behaviors and the command names and fields for old and new library/extension combinations. Initial Python dates are serialized by `command.py` with `isoformat()`; `datetime` is a `date` subclass, so the first branch also formats datetimes. `inline_date.py` reuses the same initializer. A package-wide date search found no other date parser or formatter.

The package-wide syntax and annotation scan found no `match`/`case` statements. Built-in generics in `ui.py`, `utils.py` and the file command modules require 3.9 and are supported there. `response_handler.py` contains `tuple[...] | Callable[...]` in a **local variable annotation** on `self.command_map`; Python does not evaluate that annotation at runtime, so it does not require 3.10. Other vertical bars are comments. No additional post-3.9 syntax or evaluated union was found. The grammar check below supplements this scan; runtime verification on Python 3.9 is not done.

## Implementation plan

- [x] In `interactive-script-py/pyproject.toml`, retain version `1.0.7`, `dependencies = []` and `setuptools>=61.0`, and change:

  ```toml
  # Before
  version = "1.0.7"
  license = { file="ISC" }
  requires-python = ">=3.7"
  # After
  version = "1.0.7"
  license = { file="LICENSE" }
  requires-python = ">=3.9"
  ```

  The PEP 621 file table works with the declared setuptools floor and includes the actual ISC text; do not replace it with a newer SPDX-only syntax that requires newer setuptools.

- [x] In `interactive-script-py/interactive_script_py/commands/input_date.py`, remove `from dateutil import tz`. Preserve the existing exception handler and all other behavior. Change the parsing and conversion lines:

  ```python
  # Before
  dt_object = datetime.fromisoformat(result_value) if result_value else None
  # ...
  local_timezone = tz.tzlocal()
  dt_local = dt_object.astimezone(local_timezone)

  # After
  iso_value = result_value[:-1] + "+00:00" if result_value.endswith("Z") else result_value
  dt_object = datetime.fromisoformat(iso_value) if iso_value else None
  # ...
  dt_local = dt_object.astimezone()
  ```

  Only normalize a trailing uppercase `Z`; retain support for offsets, naive timestamps and date-only strings. The no-argument conversion uses the local offset at the represented instant. Do not change the wire format or the public result type as part of this task.

- [x] In `interactive-script-py/README.md`, add after the introductory description: `Requires Python 3.9 or later. The package has no runtime dependencies.` This states the new floor and supports the declared empty dependency list.
- [ ] Run the acceptance checks below on Python 3.12, including the Python 3.9 grammar check and the VS Code instance. Do not add unit tests or a test framework.

## Concerns / Open questions

- **Local time and daylight saving:** `tz.tzlocal()` handles seasonal offsets. Use `dt_object.astimezone()` without an argument, which uses the local offset at that instant via system local time. A current fixed offset can shift the date: in a UTC+3 summer zone, `2020-07-01T21:00:00Z` is July 2, but a winter UTC+2 offset yields July 1. This standard-library conversion preserves local-date behavior.
- **Older peers:** keep JSON keys, date-only output and UTC `Z` replies unchanged. This client accepts the existing webview's `Z` and offset forms; old clients and extension versions see no new message format. The fix cannot repair an already published old Python client running on Python 3.9 with a `Z` reply.
- **Build dependencies versus runtime dependencies:** neither the base interpreter nor a fresh venv has setuptools or wheel. Use pip's default build isolation for install and wheel: pip downloads setuptools into a temporary build environment, without installing it globally. The package still has no runtime dependencies. Inspect the wheel's METADATA rather than requiring `python -m build`.
- **Verification environment:** only Python 3.12 is installed; do not install 3.9. Check 3.9 grammar and the annotation scan, and record actual Python 3.9 runtime verification as not done. Avoid relying on `tools/repro/pystub`: `e2e.js` unconditionally adds it and the source tree to `PYTHONPATH`, so it proves the protocol flow but not a clean installation.

## Acceptance criteria

Run from the repository root in PowerShell, with Python 3.12 and Node/dependencies available. The temporary path deliberately contains spaces and non-ASCII text. Pass paths as separate arguments; do not construct a shell command from them. Keep the venv for the VS Code checks, then remove only the temporary directory created here. Do not install Python 3.9; record its runtime verification as not done.

```powershell
$repo = (Get-Location).Path
$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ("interactive script перевірка " + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tempRoot | Out-Null
py -3.12 -m venv (Join-Path $tempRoot 'venv')
$python = Join-Path $tempRoot 'venv\Scripts\python.exe'
& $python -m pip --version
& $python -m pip install (Join-Path $repo 'interactive-script-py')
```

The last command succeeds with the local package, and pip installs no runtime dependencies. Default build isolation downloads setuptools into a temporary build environment. For a clean import, remove inherited `PYTHONPATH` and run outside the repository; `-I` also excludes user site packages and the current directory:

```powershell
Push-Location $tempRoot
$savedPythonPath = $env:PYTHONPATH
Remove-Item Env:PYTHONPATH -ErrorAction SilentlyContinue
& $python -I -c "import interactive_script_py, importlib.util; print(interactive_script_py.__file__); print('dateutil:', importlib.util.find_spec('dateutil'))"
Pop-Location
$env:PYTHONPATH = $savedPythonPath
```

The path printed is under this venv's `site-packages`, and `dateutil: None` appears; there is no traceback. Check Python 3.9 grammar for every package `.py` file with the 3.12 interpreter:

```powershell
& $python -I -c "import ast,pathlib,sys; root=pathlib.Path(sys.argv[1]); files=list(root.rglob('*.py')); assert files; [ast.parse(p.read_bytes(), filename=str(p), feature_version=(3, 9)) for p in files]; print('Python 3.9 grammar OK:', len(files), 'files')" (Join-Path $repo 'interactive-script-py\interactive_script_py')
```

Expect `Python 3.9 grammar OK` and a nonzero file count, with no syntax error. This is a grammar check, not a Python 3.9 runtime check. Next exercise both response types and serialization in the installed package on 3.12 (including the UTC suffix actually sent by the webview):

```powershell
@'
from datetime import date, datetime
from interactive_script_py.commands.input_date import DateInputData, date_input
from interactive_script_py.commands.inline_date import InlineDateInputCommand
from interactive_script_py.utils import message_from_string
import json
for value in ("2020-01-02T00:00:00.000Z", "2020-07-01T21:00:00Z", "2020-01-01T22:00:00Z", "2020-01-02T03:00:00+03:00", "2020-01-02T12:00:00", "2020-01-02"):
    expected = datetime.fromisoformat(value[:-1] + "+00:00" if value.endswith("Z") else value).astimezone().date()
    for command in ("input.date", "inline.date"):
        message = message_from_string('[>-command-<] ' + json.dumps({'command': command, 'data': {'result': value}}))
        assert message.data.result == expected, (command, value, message.data.result, expected)
data = DateInputData(); data.init({'result': ''}); assert data.result is None
data.init({'result': 'invalid'}); assert data.result is None
data.init({'result': date(2020, 1, 2)}); assert data.result == date(2020, 1, 2)
assert json.loads(date_input({'result': date(2020, 1, 2)}).to_json())['data']['result'] == '2020-01-02'
print('date checks passed')
'@ | & $python -I -
```

Expect one warning for `invalid`, then `date checks passed`, with no assertion failures. Check the wheel metadata using the same venv; `pip wheel` is the fallback when `python -m build` is unavailable:

```powershell
$wheelDir = Join-Path $tempRoot 'wheelhouse'
& $python -m pip wheel --no-deps --wheel-dir $wheelDir (Join-Path $repo 'interactive-script-py')
& $python -I -c "import glob,sys,zipfile,email; p=glob.glob(sys.argv[1]+'/*.whl'); assert len(p)==1; z=zipfile.ZipFile(p[0]); m=email.message_from_bytes(z.read(next(n for n in z.namelist() if n.endswith('.dist-info/METADATA')))); print('Name:',m['Name']); print('Version:',m['Version']); print('Requires-Python:',m['Requires-Python']); print('Requires-Dist:',m.get_all('Requires-Dist')); print('License:',m.get('License')); assert m['Name']=='interactive-script-py' and m['Version']=='1.0.7' and m['Requires-Python']=='>=3.9' and not m.get_all('Requires-Dist') and 'ISC License' in m.get('License','')" $wheelDir
```

Expect the specified name, version and Python floor, `Requires-Dist: None`, and ISC license text; the assertion exits successfully. Check the wheel also contains the `LICENSE` file. Build tools may leave ordinary build/egg-info artifacts in the package directory; remove only artifacts created by this verification, preserving pre-existing files.

Run both demos through the real host harness (it auto-replies with a UTC value and injects its stub, so the separate clean import above remains essential):

```powershell
npm run compile
$savedPath = $env:PATH
$env:PATH = (Join-Path $tempRoot 'venv\Scripts') + [IO.Path]::PathSeparator + $env:PATH
python --version
$env:REPLY = '2020-01-02T12:00:00.000Z'
node tools/repro/e2e.js python_demo/components/ui_dialog_date_input.py
node tools/repro/e2e.js python_demo/components/ui_inline_date_input.py
Remove-Item Env:REPLY
$env:PATH = $savedPath
```

`python --version` reports 3.12. Each run shows three respective `input.date` or `inline.date` commands, logs the local date returned from the first two, reaches `End of demo.` and `script.stop`, with no traceback, parse warning or `TIMEOUT`. The harness does not assert these outcomes automatically.

For the isolated VS Code test instance, run `node tools/dev-instance/index.mjs start`, set `interactiveScript.pythonPathSource` to `manual` and `interactiveScript.manualPythonPath` to the venv Python path in the instance's settings, open each of the two demo files and run **Interactive Script: Run Script**. Select dates and proceed through all three prompts in each. Confirm the initial 2020-01-01 date displays, the selected local date and button appear in the output, the demos reach their end, and no import or parsing errors appear. This exercises the actual webview, including its `Z` replies. Stop with `node tools/dev-instance/index.mjs stop`. Finally remove the specific `$tempRoot` created above with `Remove-Item -LiteralPath $tempRoot -Recurse -Force` after confirming its value.

## Files changed

- `interactive-script-py/pyproject.toml` — Python floor and license file metadata; version remains `1.0.7`.
- `interactive-script-py/interactive_script_py/commands/input_date.py` — standard-library timezone and `Z` normalization.
- `interactive-script-py/README.md` — installation requirements.
- `doc/tasks/US-004-python-package-metadata/README.md` — this plan.

No changes needed: `interactive-script-py/LICENSE`, `interactive-script-py/interactive_script_py/command.py`, `commands/inline_date.py`, `response_handler.py`, other Python modules, `shared/commands/input-date.ts`, `shared/commands/inline-date.ts`, `src/`, `webview-ui/`, JS and PowerShell libraries, demos, `tools/repro/` (including its stub), public API documentation, epic and dashboard. The protocol and demo behavior stay the same.

## Verification (epic lead, 2026-12-05)

- Clean Python 3.12 venv under a path with spaces and Cyrillic: `pip install` of the local folder installed only
  `interactive-script-py 1.0.7` (pip fetched setuptools into its temporary build environment); `python -I` import from
  `site-packages` with `PYTHONPATH` unset works, `dateutil: None`.
- Date conversion: `2020-07-01T21:00:00.000Z` → 2020-07-02 and `2020-01-01T22:00:00.000Z` → 2020-01-02 in a zone with
  daylight saving (UTC+2/+3), plus offset, naive and date-only values, for `input.date` and `inline.date`.
- Wheel (`pip wheel --no-deps`): `Requires-Python: >=3.9`, no `Requires-Dist`, ISC license text and
  `dist-info/licenses/LICENSE`. Python 3.9 grammar check (`ast.parse(feature_version=(3, 9))`) passed for 36 files.
- `e2e.js` with the venv's Python: both date demos finish and log `2020-07-02`. VS Code test instance:
  `ui_dialog_date_input.py`, with OK pressed in the real webview on the dialog that has an initial date, logged
  `2020-01-01`, so the webview's UTC `Z` reply converts back to the selected local date.
- Not done: runtime check on a real Python 3.9 (not installed, by decision).
