# interactive-script-js

This library is designed to be used together with the [Interactive Script](https://marketplace.visualstudio.com/items?itemName=andriy-viyatyk.interactive-script) extension for Visual Studio Code.

It provides JavaScript/TypeScript API for interacting with the extension's interactive UI components inside your scripts.

Node.js 16 or later is required.

For detailed documentation, examples, and usage instructions, please visit the [project repository](https://github.com/andriy-viyatyk/interactive-script).

```ts
import ui, { styledText } from "interactive-script-js";

const progress = ui.show.progress("Working...");
progress.completeWhenPromise(Promise.resolve(), styledText("Done").color("lime").value);
```

`Progress.conpleteWhenPromise()` remains available as a deprecated alias; use the correctly spelled
`Progress.completeWhenPromise()` in new scripts.
