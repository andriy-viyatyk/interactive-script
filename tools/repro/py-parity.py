# US-013 parity: ui.show.text_block returns an updatable TextBlock; ui.ping awaits the webview's reply
# (the e2e harness does not answer ping: run it there with NO_PING=1).
import asyncio
import os

from interactive_script_py import ui, TextBlock


async def main():
    block = ui.show.text_block({"text": "first", "title": "Block"})
    assert isinstance(block, TextBlock)
    block.text = "second"
    block.title = "Block (updated)"
    ui.log(f"same id: {block.commandId == block.raw_command.commandId}, command: {block.command}")
    plain = ui.show.text_block("plain string block")
    plain.text = "plain string block, updated"
    if not os.environ.get("NO_PING"):
        reply = await asyncio.wait_for(ui.ping(), 5)
        ui.log(f"ping reply: {reply.command}")
    ui.success("py parity done")


asyncio.run(main())
