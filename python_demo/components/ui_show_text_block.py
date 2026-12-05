import asyncio
from interactive_script_py import ui, styled_text
from utils import longText

async def text_block_demo():
    ui.success("TextBlock Demo").font_size(18).print()

    ui.log("")
    ui.text("You can show large text in a block that have options to copy and open in a new window.")
    block = ui.show.text_block(longText)
    await asyncio.sleep(1)
    block.text = "Updated text in the same TextBlock command."

    ui.log("")
    ui.text("You can also add styled title")
    styled_block = ui.show.text_block({
        "text": "This is text block with styled title.",
        "title": styled_text("Styled Title").color("yellow").value,
    })
    await asyncio.sleep(1)
    styled_block.title = styled_text("Updated title").bold().color("lime").value
    raw_command = styled_block.raw_command
    ui.info(f"TextBlock raw command: {raw_command.command} / {raw_command.commandId}")

    ping_reply = await ui.ping()
    ui.success(f"Ping reply received: {ping_reply.command}")

    ui.log("")
    ui.success("End of Demo.")
    
if __name__ == "__main__":
    asyncio.run(text_block_demo())
