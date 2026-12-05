import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    assignRowIds,
    blankToUndefined,
    getScriptGridData,
    isNumericText,
    idColumnKey,
    numericTextSortValue,
    parse,
    removeIdColumn,
    serialize,
} from "../../webview-ui/src/grid-data";

const check = (label: string, condition: boolean) => assert.equal(condition, true, label);
const fixtureDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../tools/repro-webview/fixtures");
let fixtureNames: string[];
try {
    fixtureNames = await readdir(fixtureDirectory);
} catch (error) {
    throw new Error(`Grid-data fixtures directory is missing: ${fixtureDirectory}`, { cause: error });
}
check("fixture directory contains files", fixtureNames.length > 0);

for (const fileName of fixtureNames) {
    const content = await readFile(path.join(fixtureDirectory, fileName), "utf8");
    if (fileName.endsWith(".grid.csv")) {
        const options = { withColumns: true, delimiter: "," };
        const first = parse(content, "csv", options);
        const serialized = serialize(first.rows, first.columns, "csv", options);
        const second = parse(serialized, "csv", options);
        const keys = first.columns.map((column) => column.key);
        check(`${fileName}: CSV keys round-trip`, JSON.stringify(keys) === JSON.stringify(second.columns.map((column) => column.key)));
        const normalize = (rows: Record<string, unknown>[]) => rows.map((row) => Object.fromEntries(keys.map((key) => [key, row[key] ?? ""])));
        assert.deepEqual(normalize(second.rows), normalize(first.rows), `${fileName}: CSV rows round-trip`);
    } else if (fileName.endsWith(".grid.json")) {
        const first = parse(content, "json", { withColumns: false, delimiter: ",", allRows: true });
        const serialized = serialize(first.rows, first.columns, "json", { withColumns: false, delimiter: "," });
        const second = parse(serialized, "json", { withColumns: false, delimiter: ",", allRows: true });
        assert.deepEqual(second.rows, first.rows, `${fileName}: JSON rows round-trip`);
        assert.deepEqual(second.columns.map((column) => column.key), first.columns.map((column) => column.key), `${fileName}: JSON columns round-trip`);
    } else {
        throw new Error(`Unexpected grid-data fixture: ${fileName}`);
    }
}
// An object that holds arrays, such as a nodes/links document, is not tabular (B6).
assert.throws(() => parse(JSON.stringify({ nodes: [{ id: "a" }], links: [] }), "json", { withColumns: false, delimiter: "," }), { message: "Not tabular JSON" });

console.log("== CSV parser, writer and accepted differences ==");
const headerOnly = parse("name,age\n", "csv", { withColumns: true, delimiter: "," });
assert.deepEqual(headerOnly.rows, []);
assert.equal(serialize([], headerOnly.columns, "csv", { withColumns: true, delimiter: "," }), "name,age\n");
const noHeader = parse("a,b\n1,2,extra\n3\n", "csv", { withColumns: false, delimiter: "," });
assert.deepEqual(noHeader.columns.map((column) => column.key), ["0", "1", "2"]);
assert.deepEqual(noHeader.rows[1], { "0": "1", "1": "2", "2": "extra" });
assert.deepEqual(noHeader.rows[2], { "0": "3" });
assert.deepEqual(parse("\"\"\n", "csv", { withColumns: false, delimiter: "," }).rows, [], "a quoted single empty field is dropped");
assert.deepEqual(parse("", "csv", { withColumns: true, delimiter: "," }), { columns: [], rows: [] }, "empty CSV has no schema");
assert.deepEqual(parse("   \r\n\t", "csv", { withColumns: false, delimiter: "," }).rows, [], "whitespace-only content has no rows");
assert.deepEqual(parse("a,b\r1,2\n3,4\r\n", "csv", { withColumns: false, delimiter: "," }).rows, [{ "0": "a", "1": "b" }, { "0": "1", "1": "2" }, { "0": "3", "1": "4" }]);
assert.equal(parse("\uFEFFname,value\nAnn,1\n", "csv", { withColumns: true, delimiter: "," }).columns[0].key, "\uFEFFname");
assert.deepEqual(parse("a;b\n\"one;two\";\"say \"\"hi\"\"\"\n", "csv", { withColumns: true, delimiter: ";" }).rows, [{ a: "one;two", b: 'say "hi"' }]);
assert.deepEqual(parse("a\tb\n1\t2\n", "csv", { withColumns: true, delimiter: "\t" }).rows, [{ a: "1", b: "2" }]);
assert.deepEqual(parse("left|right\n\"line1\r\nline2\"|x\n", "csv", { withColumns: true, delimiter: "|" }).rows, [{ left: "line1\r\nline2", right: "x" }]);
const headerCollision = parse("x,x,x_2,,#intrnl-id\n1,2,3,4,5\n", "csv", { withColumns: true, delimiter: "," });
assert.deepEqual(headerCollision.columns.map((column) => column.key), ["x", "x_3", "x_2", "column_4"]);
assert.deepEqual(headerCollision.rows[0], { x: "1", x_3: "2", x_2: "3", column_4: "4", [idColumnKey]: "5" });
check("CSV values stay strings", typeof headerCollision.rows[0].x === "string");
for (const invalidDelimiter of ['"', "\r", "\n"]) {
    assert.throws(() => parse("a,b\n", "csv", { withColumns: true, delimiter: invalidDelimiter }), { kind: "csv" });
}
for (const malformed of ['a,"open', 'ab"cd,ef', '"ok"x,y']) {
    assert.throws(() => parse(malformed, "csv", { withColumns: false, delimiter: "," }), { kind: "csv" });
}

console.log("== JSON validation, metadata, ids and helpers ==");
assert.throws(() => parse("{", "json", { withColumns: false, delimiter: "," }), { message: /^JSON parse error:/ });
assert.throws(() => parse('{"x":1}', "json", { withColumns: false, delimiter: "," }), { kind: "not-tabular" });
assert.throws(() => parse("[1]", "json", { withColumns: false, delimiter: "," }), { kind: "not-tabular" });
assert.throws(() => parse(JSON.stringify({ type: "packed-array", map: { a: "name" }, items: [{ missing: "x" }] }), "json", { withColumns: false, delimiter: "," }), { message: "Not tabular JSON" });
const metadata = [{ key: "name", title: "Display name", width: 181, dataType: "string" as const, options: ["a"], hidden: true, readonly: true }];
const editorData = parse('[{"name":"1","count":"2"}]', "json", { withColumns: false, delimiter: ",", columns: metadata });
assert.deepEqual(editorData.columns[0], { key: "name", name: "Display name", width: 181, dataType: "string", numericText: true, options: ["a"], hidden: true, readonly: true });
const scriptData = getScriptGridData([], metadata);
assert.deepEqual(scriptData.columns.map((column) => column.key), ["name"], "explicit columns are retained when there are no rows");
// The allocator gives fresh ids to rows without one, continuing from the caller's high-water mark (B5).
const assigned = assignRowIds([{ value: "a" }], 4);
const added = assignRowIds([{ value: "b" }], assigned.nextId);
check("ids grow monotonically", [...assigned.rows, ...added.rows].map((row) => row[idColumnKey]).join(",") === "4,5");
check("an id above the high-water mark moves it", assignRowIds([{ [idColumnKey]: "9" }], 5).nextId === 11);
assert.deepEqual(removeIdColumn([...assigned.rows, ...added.rows]), [{ value: "a" }, { value: "b" }]);
check("serialized output strips internal ids", !serialize([...assigned.rows, ...added.rows], [{ key: "value", name: "value", width: 100, dataType: "string" }], "json", { withColumns: false, delimiter: "," }).includes(idColumnKey));
check("CSV output strips internal ids", !serialize([...assigned.rows, ...added.rows], [{ key: "value", name: "value", width: 100, dataType: "string" }], "csv", { withColumns: true, delimiter: "," }).includes(idColumnKey));
assert.equal(blankToUndefined("  "), undefined);
assert.equal(blankToUndefined("2.5"), 2.5);
assert.equal(blankToUndefined("nope"), null);
assert.deepEqual(["2", "10", "-3", "1.25"].map(numericTextSortValue), [2, 10, -3, 1.25]);
assert.equal(numericTextSortValue("  "), "  ");
assert.equal(numericTextSortValue("abc"), "abc");
check("numeric text helper rejects mixed number/string values", !isNumericText([2, "10"]));
check("numeric text inference ignores blank values", parse('[{"n":" "},{"n":"2"},{"n":"10"}]', "json", { withColumns: false, delimiter: "," }).columns[0].numericText === true);
check("numeric text inference rejects mixed values", !parse('[{"n":"2"},{"n":"two"}]', "json", { withColumns: false, delimiter: "," }).columns[0].numericText);
check("numeric text inference rejects non-finite values", !parse('[{"n":"2"},{"n":"Infinity"}]', "json", { withColumns: false, delimiter: "," }).columns[0].numericText);
const csvWriter = serialize([{ object: { a: 1 }, value: Infinity, flag: true }], ["object", "value", "flag"].map((key) => ({ key, name: key, width: 100, dataType: "string" as const })), "csv", { withColumns: false, delimiter: "," });
assert.equal(csvWriter, '"{""a"":1}",,true\n', "objects are written as quoted JSON");

console.log("grid-data fixture and inline checks passed");
