// CSV round-trip repro using the framework-free content pipeline.
import { strict as assert } from "node:assert";
import { parse, serialize, idColumnKey } from "../../webview-ui/src/grid-data";

const options = { withColumns: true, delimiter: "," };
const ragged = parse("name,age,city\nAnn,30,Kyiv\nBob,25\n", "csv", options);
assert.deepEqual(ragged.rows, [{ name: "Ann", age: "30", city: "Kyiv" }, { name: "Bob", age: "25" }]);
assert.deepEqual(parse("name,age,city\nAnn,30,Kyiv\nBob,25\n", "csv", { ...options, withColumns: false }).rows, [
    { "0": "name", "1": "age", "2": "city" }, { "0": "Ann", "1": "30", "2": "Kyiv" }, { "0": "Bob", "1": "25" },
]);

const { GridEditorModel } = await import("../../webview-ui/src/views/grid-editor/GridEditorModel");
const emptyCsvModel = new GridEditorModel(() => {}, () => {}, {
    initialDocument: { content: "", isCsv: true },
    appInput: { viewType: "grid", gridInput: {} },
});
assert.equal(emptyCsvModel.snapshot.columns.length, 0);
assert.equal(emptyCsvModel.snapshot.writable, false, "no-schema CSV cannot be written through the editor model");
assert.equal(emptyCsvModel.markDirty(), false, "no-schema CSV rejects edits through the editor model");
emptyCsvModel.saveAs("json");
emptyCsvModel.dispose();
const rows = ragged.rows.map((row, index) => ({ ...row, [idColumnKey]: String(index) }));
rows[0].name = "Ann-edited";
assert.equal(serialize(rows, ragged.columns, "csv", options), "name,age,city\nAnn-edited,30,Kyiv\nBob,25,\n");

const duplicate = parse("x,x,x_2\n1,2,3\n", "csv", options);
assert.deepEqual(duplicate.columns.map((column) => column.key), ["x", "x_3", "x_2"]);
assert.deepEqual(duplicate.rows, [{ x: "1", x_3: "2", x_2: "3" }]);
const long = parse("a,b\n1,2,extra\n", "csv", options);
assert.deepEqual(long.columns.map((column) => column.key), ["a", "b", "column_3"]);
assert.equal(long.rows[0].column_3, "extra");

let invalidThrew = false;
try { parse('a,b\n"unterminated,2', "csv", options); } catch { invalidThrew = true; }
assert.equal(invalidThrew, true);
assert.equal(parse("a,b\n1,2\n", "csv", options).rows[0].a, "1", "a valid parse recovers after invalid input");
assert.equal(serialize([], [{ key: "a", name: "a", width: 100, dataType: "string" }, { key: "b", name: "b", width: 100, dataType: "string" }], "csv", options), "a,b\n", "header survives deleting all data rows");
console.log("webview CSV pipeline checks passed");
