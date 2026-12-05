# Old-library check: interactive-script-py 1.0.7 from PyPI (tools/repro/.compat/py), see README.md.
import asyncio
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".compat", "py"))

from interactive_script_py import ui  # noqa: E402


async def main():
    ui.log("compat py: plain log")
    ui.log([{"text": "compat py: styled", "styles": {"color": "cyan"}}])
    ui.warn("compat py: warn")
    progress = ui.show.progress("compat py: progress")
    progress.completed = True
    ui.show.text_block({"title": "compat py: block", "text": "first"})
    answer = await ui.dialog.confirm("compat py: confirm?")
    ui.log(f"compat py: answer {answer}")
    ui.success("compat py done")


asyncio.run(main())
