// CSV round-trip repro using the production parser and serializer.
import { strict as assert } from "node:assert";
import { csvToRecords, parseEditorCsv } from "../../webview-ui/src/common/utils/csvUtils";
import { rowsToCsvText } from "../../webview-ui/src/controls/AVGrid/avGridUtils";
import { idColumnKey } from "../../webview-ui/src/components/useGridData";

const show = (label: string, value: unknown) => console.log(label.padEnd(50), JSON.stringify(value));
const check = (label: string, condition: boolean) => {
    assert.equal(condition, true, label);
    console.log(`${label}: passed`);
};

console.log("== Ragged CSV parsing ==");
const ragged = "name,age,city\nAnn,30,Kyiv\nBob,25\n";
const noHeader = csvToRecords(ragged, false, ",");
const withHeader = csvToRecords(ragged, true, ",");
show("no-header records", noHeader);
show("header records", withHeader);
assert.deepEqual(noHeader, [["name", "age", "city"], ["Ann", "30", "Kyiv"], ["Bob", "25"]]);
assert.deepEqual(withHeader, [{ name: "Ann", age: "30", city: "Kyiv" }, { name: "Bob", age: "25" }]);

console.log("\n== No-column write is suppressed ==");
const noContent = rowsToCsvText([{}], [], false, ",");
show("no content sent", noContent === undefined);
check("no content sent", noContent === undefined);

console.log("\n== External schema includes added columns ==");
const parsed = parseEditorCsv("a,b,c\n1,2,X\n3,4,Y\n", true, ",");
const rows = parsed.rows.map((row, index) => ({ ...row, [idColumnKey]: String(index) }));
rows[0].a = "1-edited";
const content = rowsToCsvText(rows, parsed.columns.map((key) => ({ key, name: key, width: 100 })), true, ",");
show("content written after external schema edit", content);
assert.equal(content, "a,b,c\n1-edited,2,X\n3,4,Y\n");

console.log("\n== Duplicate and colliding headers ==");
show("duplicate headers", csvToRecords("x,x\n1,2\n", true, ","));
assert.deepEqual(csvToRecords("x,x\n1,2\n", true, ","), [{ x: "1", x_2: "2" }]);
const collision = csvToRecords("x,x,x_2\n1,2,3\n", true, ",");
show("collision headers", collision);
check("duplicate/collision check", collision[0].x === "1" && collision[0].x_3 === "2" && collision[0].x_2 === "3");

console.log("\n== Long rows and parser recovery ==");
const long = parseEditorCsv("a,b\n1,2,extra\n", true, ",");
check("extra-field check", long.columns.length === 3 && long.rows[0].column_3 === "extra");
let invalidThrew = false;
try { parseEditorCsv('a,b\n"unterminated,2', true, ","); } catch { invalidThrew = true; }
check("invalid-quote recovery check", invalidThrew && parseEditorCsv("a,b\n1,2\n", true, ",").rows[0].a === "1");

console.log("\n== Delete all rows preserves known header ==");
const emptyWithHeader = rowsToCsvText([], [{ key: "a", name: "a" }, { key: "b", name: "b" }], true, ",");
show("delete-all header", emptyWithHeader);
assert.equal(emptyWithHeader, "a,b\n");
