import assert from "node:assert/strict";
import ui, { Progress, StyledText, styledText, namedColors, PackedGridArray } from "interactive-script-js";

assert.equal(typeof ui.log, "function");
assert.equal(ui.Progress, Progress);
assert.equal(ui.StyledText, StyledText);
assert.equal(ui.styledText, styledText);
assert.equal(ui.namedColors, namedColors);
assert.equal(ui.PackedGridArray, PackedGridArray);
console.log("native ESM import shape ok");
