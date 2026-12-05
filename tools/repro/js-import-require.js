const assert = require("node:assert/strict");
const pkg = require("interactive-script-js");
const names = ["Progress", "StyledText", "styledText", "namedColors", "PackedGridArray"];
const { Progress, StyledText, styledText, namedColors, PackedGridArray } = pkg;

assert.equal(pkg.default, pkg);
assert.equal(typeof pkg.log, "function");
for (const [name, value] of Object.entries({ Progress, StyledText, styledText, namedColors, PackedGridArray })) {
    assert.ok(value, `missing named export ${name}`);
    assert.equal(pkg[name], value, `${name} does not match the ui property`);
}
console.log("require import shape ok");
