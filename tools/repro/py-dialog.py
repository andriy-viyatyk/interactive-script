# Waits for a dialog answer through interactive-script-py.
import asyncio
from interactive_script_py import ui
async def main():
    print("answer:", await ui.dialog.confirm("Proceed?"), flush=True)
asyncio.run(main())
