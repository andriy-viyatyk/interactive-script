import * as assert from "node:assert/strict";
import ui, { Progress, StyledText, styledText, namedColors, PackedGridArray } from "interactive-script-js";

assert.equal(typeof ui.log, "function");
assert.equal((ui as any).Progress, Progress);
assert.equal((ui as any).StyledText, StyledText);
assert.equal((ui as any).styledText, styledText);
assert.equal((ui as any).namedColors, namedColors);
assert.equal((ui as any).PackedGridArray, PackedGridArray);

async function checkProgressSpelling() {
    const current = new Progress({ command: "output.progress", commandId: "new-spelling", data: {} });
    const legacy = new Progress({ command: "output.progress", commandId: "old-spelling", data: {} });
    // The library writes commands to the real stdout (not console.log), so the update lines are checked by
    // js-lifetime.mjs, which reads this process's stdout.
    current.completeWhenPromise(Promise.resolve(), "new complete");
    legacy.conpleteWhenPromise(Promise.resolve(), "old complete");
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(current.completed, true);
    assert.equal(current.label, "new complete");
    assert.equal(legacy.completed, true);
    assert.equal(legacy.label, "old complete");
}

checkProgressSpelling().then(() => console.log("TypeScript import and progress aliases ok"));
