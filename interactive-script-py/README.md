# interactive-script-py

This library is designed to be used together with the [Interactive Script](https://marketplace.visualstudio.com/items?itemName=andriy-viyatyk.interactive-script) extension for Visual Studio Code.

It provides Python API for interacting with the extension's interactive UI components inside your scripts.

Requires Python 3.9 or later. The package has no runtime dependencies.

```python
import asyncio
from interactive_script_py import ui

async def main():
    block = ui.show.text_block({"text": "Starting", "title": "Job"})
    block.text = "Finished"  # updates the same output.text command ID
    block.title = "Result"
    raw = block.raw_command  # original TextCommand
    reply = await ui.ping()  # response message; request is correlated and awaited
    ui.success(f"Received {reply.command}")

asyncio.run(main())
```

`ui.show.text_block()` accepts a string or a dictionary with `text` and optional `title`. It sends once initially and returns a `TextBlock`; assignments to `text` or `title` update its original command and preserve the other field. The wrapper forwards `command`, `commandId`, `isEvent`, `data`, `to_json()` and `init()` for common raw-command usage. Its type is `TextBlock`, not `TextCommand`; use `raw_command` when exact command identity is required.

`await ui.ping()` returns the decoded response message, like JavaScript's `await ui.ping()`. It uses the response handler's normal command ID correlation and EOF/cancellation behavior.

The library announces its protocol version before its first command. Its release version is read from installed Python
distribution metadata; source-only runs where that metadata is unavailable use `unknown`. Importing the package alone
does not write a command.

For detailed documentation, examples, and usage instructions, please visit the [project repository](https://github.com/andriy-viyatyk/interactive-script): the [API reference](https://github.com/andriy-viyatyk/interactive-script/blob/main/documentation/api.md) and the [Python demos](https://github.com/andriy-viyatyk/interactive-script/tree/main/python_demo).
