# Prints its pid, then waits for a dialog answer through interactive-script-py (used by stop-kill.js).
import asyncio, os
from interactive_script_py import ui
print("pid", os.getpid(), flush=True)
async def main():
    print("answer:", await ui.dialog.confirm("Proceed?"), flush=True)
asyncio.run(main())
