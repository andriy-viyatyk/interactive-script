# Text typed into a Script UI dialog reaches the Python script mis-decoded (stdin read as cp1252 on Windows).
import asyncio
from interactive_script_py import ui
async def main():
    r = await ui.dialog.text_input("Type something")
    ui.log("python received: " + r.result + "  (ascii repr: " + ascii(r.result) + ")")
asyncio.run(main())
