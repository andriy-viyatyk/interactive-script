// Pure data and number-conversion checks against the current framework-free grid sources.
// Verify B7's rendered zero and search behavior in the isolated VS Code instance.
import assert from "node:assert/strict";
import { blankToUndefined, parseGridNumber, normalizeScriptRows } from "../../webview-ui/src/grid-data";

const rows = normalizeScriptRows([{ label: "zero", value: 0 }, { label: "five", value: 5 }]);
assert.equal(rows[0].value, 0, "the grid data path retains a numeric zero");
assert.equal(rows[0].label, "zero");
console.log("B7 data path retains zero; verify its rendered cell and search match in the VS Code instance.");

for (const [input, expected] of [["3.14", 3.14], ["12abc", undefined], ["1e3", 1000], ["", undefined], ["  ", undefined]] as const) {
    assert.equal(parseGridNumber(input), expected, `parseGridNumber(${JSON.stringify(input)})`);
}
assert.equal(blankToUndefined(""), undefined, "clearing a number cell is accepted");
assert.equal(blankToUndefined("  "), undefined, "whitespace clears a number cell");
assert.equal(blankToUndefined("3.14"), 3.14);
assert.equal(blankToUndefined("12abc"), null, "invalid numeric text returns the validator rejection sentinel");
assert.equal(blankToUndefined("Infinity"), null, "non-finite numbers are rejected");
console.log("Framework-free grid number conversion and validation checks passed.");
