// GridEditorModel behavior repro; this is an executable scenario script, not a test framework.
const posted: any[] = [];
const { GridEditorModel } = await import("../../webview-ui/src/views/grid-editor/GridEditorModel");
const { parseGridNumber } = await import("../../webview-ui/src/grid-columns");
const { PackedGridArray } = await import("../../shared/PackedGridArray");
const check = (label: string, condition: boolean) => {
    if (!condition) throw new Error(`FAILED: ${label}`);
    console.log(`${label}: passed`);
};
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
const clearPosts = () => { posted.length = 0; };

function createModel(content: string, isCsv = false, withColumns = false) {
    const model = new GridEditorModel((message) => posted.push(message), () => {}, {
        initialDocument: { content, isCsv },
        appInput: { viewType: isCsv ? "grid" : "json", gridInput: {} },
    });
    model.setCsvOptions({ withColumns });
    const state = { rows: model.snapshot.rows, columns: model.snapshot.columns, filters: 0, sorts: 0, focuses: 0 };
    const grid = {
        getRows: () => state.rows,
        getColumns: () => state.columns as any,
        setRows: (rows: readonly any[]) => { state.rows = rows as any[]; },
        setColumns: (columns: any[]) => { state.columns = columns as any[]; },
        clearFilters: () => { state.filters++; },
        setSort: (_sort: undefined) => { state.sorts++; },
        clearFocus: () => { state.focuses++; },
        setOptions: (_options: any) => {},
    };
    model.attachGrid(grid);
    return { model, grid, state };
}

console.log("== Monotonic row keys across outside growth, shrink and reparse ==");
const { model: m, grid, state } = createModel("[]");
m.receiveContent(JSON.stringify([{ n: "a" }, { n: "b" }, { n: "c" }]));
const firstKeys = state.rows.map((row) => m.getRowKey(row));
const newRow = m.newRow(3);
const newKey = m.getRowKey(newRow);
state.rows = [...state.rows, newRow];
newRow.n = "typed into the new row";
check("new row gets a distinct increasing identity", Number(newKey.slice(9)) > Number(firstKeys.at(-1)?.slice(9)) && new Set([...firstKeys, newKey]).size === 4);
const beforeReparse = Number(newKey.slice(9));
m.receiveContent('[{"n":"short"}]');
m.receiveContent('[{"n":"a"},{"n":"b"},{"n":"c"}]');
const reparsedKeys = state.rows.map((row) => m.getRowKey(row));
check("reparsed rows receive new monotonic identities", Number(reparsedKeys[0].slice(9)) > beforeReparse);

console.log("\n== Invalid JSON preserves last good rows and blocks writes ==");
clearPosts();
const goodCount = state.rows.length;
m.receiveContent("{");
check("invalid JSON retains rows and reports an error", state.rows.length === goodCount && m.snapshot.error.startsWith("JSON parse error:"));
check("invalid JSON blocks edits", !m.markDirty());
m.receiveContent('[{"n":"recovered"}]');
check("valid JSON recovers editing", !m.snapshot.error && state.rows[0].n === "recovered");

console.log("\n== Object roots and primitive arrays are refused ==");
for (const text of ['{"name":"pkg"}', "[1,2,3]", '{"a":1}']) {
    m.receiveContent(text);
    clearPosts();
    check("non-tabular JSON is read-only", m.snapshot.error === "Not tabular JSON" && !m.markDirty() && posted.length === 0);
}

console.log("\n== Packed JSON validation ==");
const packer = new PackedGridArray();
packer.addItems([{ city: "Kyiv", count: 2 }]);
m.receiveContent(JSON.stringify(packer.result));
check("packed data is accepted", !m.snapshot.error && state.rows[0].city === "Kyiv");
m.receiveContent(JSON.stringify({ ...packer.result, items: [{ missing: "unknown" }] }));
check("malformed packed data is rejected", m.snapshot.error === "Not tabular JSON");

console.log("\n== CSV edits survive option changes and outside edits ==");
const csv = createModel("name,age\nAnn,30\nBob,25\n", true, true);
csv.state.rows[0].age = "99";
clearPosts();
csv.model.markDirty();
await flush();
check("first CSV edit posts once", posted.length === 1 && csv.model.content.includes("Ann,99"));
clearPosts();
csv.model.setCsvOptions({ delimiter: ";" });
csv.model.setCsvOptions({ delimiter: "," });
csv.model.setCsvOptions({ withColumns: false });
csv.model.setCsvOptions({ withColumns: true });
check("CSV option changes do not post", posted.length === 0);
csv.state.rows[1].age = "7";
csv.model.markDirty();
await flush();
check("second CSV edit retains previous edits", posted.length === 1 && csv.model.content.includes("Ann,99") && csv.model.content.includes("Bob,7"));
clearPosts();
csv.model.receiveContent("name,age,city\nAnn,99,Kyiv\nBob,7,Lviv\n");
csv.model.setCsvOptions({ delimiter: ";" });
csv.model.setCsvOptions({ delimiter: "," });
check("outside schema and option changes send no posts", posted.length === 0 && csv.state.rows[0].city === "Kyiv");

console.log("\n== Schema changes clear filters, focus and sorting ==");
csv.model.receiveContent("name,age\nAnn,99\nBob,7\n");
const before = { ...csv.state };
csv.model.receiveContent("name,age,city\nAnn,99,Kyiv\n");
check("schema change resets public grid state", csv.state.filters > before.filters && csv.state.sorts > before.sorts && csv.state.focuses > before.focuses);

console.log("\n== CSV parse errors retain rows and recover ==");
const csvCount = csv.state.rows.length;
csv.model.receiveContent('name,age\n"unterminated,2');
check("invalid CSV retains rows and disables writes", csv.state.rows.length === csvCount && csv.model.snapshot.error.startsWith("CSV parse error:") && !csv.model.markDirty());
csv.model.receiveContent("name,age\nNew,4\n");
check("valid CSV recovers after parse error", !csv.model.snapshot.error && csv.state.rows[0].name === "New");

console.log("\n== Empty CSV has no schema and cannot serialize ==");
const empty = createModel("", true);
clearPosts();
check("empty CSV blocks add and writes", empty.model.snapshot.columns.length === 0 && !empty.model.markDirty());
empty.model.saveAs("json");
check("empty CSV blocks Save As and document posts", posted.length === 0);

console.log("\n== External identity preserves a user's reserved-name column ==");
const jsonIdentity = createModel('[{"#intrnl-id":"user-value","n":1}]');
check("JSON external identity exposes user column", jsonIdentity.model.snapshot.columns.some((column) => column.key === "#intrnl-id"));
jsonIdentity.state.rows[0].n = 2;
jsonIdentity.model.markDirty();
await flush();
check("JSON save and reparse preserve user value", jsonIdentity.model.content.includes('"#intrnl-id": "user-value"'));
jsonIdentity.model.receiveContent(jsonIdentity.model.content);
check("JSON round trip keeps reserved-name value", jsonIdentity.state.rows[0]["#intrnl-id"] === "user-value");
const csvIdentity = createModel("#intrnl-id,n\nuser-value,1\n", true, true);
check("CSV external identity exposes user column", csvIdentity.model.snapshot.columns.some((column) => column.key === "#intrnl-id"));
csvIdentity.state.rows[0].n = "2";
csvIdentity.model.markDirty();
await flush();
check("CSV save and reparse preserve user value", csvIdentity.model.content.includes("user-value"));
csvIdentity.model.receiveContent(csvIdentity.model.content);
check("CSV round trip keeps reserved-name value", csvIdentity.state.rows[0]["#intrnl-id"] === "user-value");

console.log("\n== A user action coalesces edits and separate actions post separately ==");
const batched = createModel('[{"a":1,"b":2}]');
clearPosts();
const startSerializations = batched.model.serializeCount;
batched.state.rows[0].a = undefined;
batched.model.markDirty();
batched.state.rows[0].b = undefined;
batched.model.markDirty();
await flush();
check("range delete posts and serializes once", posted.length === 1 && batched.model.serializeCount - startSerializations === 1);
batched.state.rows[0].a = 5;
batched.model.markDirty();
await flush();
check("separate action posts separately", posted.length === 2 && batched.model.serializeCount - startSerializations === 2);
clearPosts();
const addedRow = batched.model.newRow(1);
batched.model.markDirty(); // av-grid's onAddRows callback runs before its insertion.
batched.state.rows = [...batched.state.rows, addedRow];
await flush();
check("add-before-insert saves the new row once", posted.length === 1 && batched.model.serializeCount - startSerializations === 3);

console.log("\n== Grid reset calls do not run on same schema ==");
const resetCounts = { ...csv.state };
csv.model.receiveContent("name,age\nOther,5\n");
check("same schema preserves filters and sort", csv.state.filters === resetCounts.filters && csv.state.sorts === resetCounts.sorts);

console.log("\n== Edit Columns applies a validated multi-column transaction ==");
const edit = createModel('[{"a":"3.14","b":"1e3","c":"9","drop":"kept","blank":" ","garbage":"12abc","flag":"false","text":23,"obj":{"x":1},"arr":[1]}]');
const initialRows = edit.state.rows;
const transaction = edit.model.beginColumnEdit()!;
const draft = (key: string) => transaction.drafts.find((column: any) => column.oldKey === key)!;
draft("a").newKey = "b";
draft("a").newDataType = "number";
draft("b").newKey = "c";
draft("b").newDataType = "number";
draft("c").newKey = "a";
draft("c").newDataType = "number";
const deletedDraft = draft("drop");
deletedDraft.newKey = "removed";
transaction.drafts.splice(transaction.drafts.indexOf(deletedDraft), 1);
transaction.drafts.push({ id: "reused", width: 100, structured: false, visible: true, newKey: "drop", newDataType: "string", newName: "Reused" });
draft("blank").newDataType = "number";
draft("garbage").newDataType = "number";
draft("flag").newDataType = "boolean";
draft("text").newDataType = "string";
clearPosts();
const transactionSerializations = edit.model.serializeCount;
const applied = edit.model.applyColumns(transaction.drafts, transaction.generation);
await flush();
const transformed = edit.state.rows[0];
check("rename cycle reads original values and preserves row identity", applied.ok && edit.state.rows[0] === initialRows[0] && transformed.a === 9 && transformed.b === 3.14 && transformed.c === 1000);
check("deleted-key reuse retains its old value and ordinary properties survive", transformed.drop === "kept" && !Object.prototype.hasOwnProperty.call(transformed, "removed") && transformed.obj.x === 1 && transformed.arr[0] === 1);
check("blank and garbage numbers are removed; decimal and exponent are numbers", !Object.prototype.hasOwnProperty.call(transformed, "blank") && !Object.prototype.hasOwnProperty.call(transformed, "garbage") && transformed.b === 3.14 && transformed.c === 1000);
check("boolean and string conversion follow the prior parse rules", transformed.flag === false && transformed.text === "23");
check("successful multi-column Apply posts and serializes exactly once", posted.length === 1 && edit.model.serializeCount - transactionSerializations === 1);

console.log("\n== Edit Columns rejects invalid drafts before mutation ==");
const invalid = createModel('[{"a":1,"b":2}]');
const invalidStart = invalid.model.beginColumnEdit()!;
const invalidBefore = JSON.stringify(invalid.state.rows);
invalidStart.drafts[1].newKey = invalidStart.drafts[0].newKey;
clearPosts();
const duplicateResult = invalid.model.applyColumns(invalidStart.drafts, invalidStart.generation);
check("duplicate keys fail without row mutation or post", !duplicateResult.ok && duplicateResult.error === "Duplicate key" && JSON.stringify(invalid.state.rows) === invalidBefore && posted.length === 0);
invalidStart.drafts[1].newKey = "";
const emptyResult = invalid.model.applyColumns(invalidStart.drafts, invalidStart.generation);
check("empty keys fail without mutation or post", !emptyResult.ok && emptyResult.error === "Key is required" && JSON.stringify(invalid.state.rows) === invalidBefore && posted.length === 0);
const structuredDraft = invalid.model.beginColumnEdit()!;
structuredDraft.drafts.find((column: any) => column.oldKey === "a")!.newDataType = "boolean";
const structuredRowDraft = structuredDraft.drafts.find((column: any) => column.oldKey === "a")!;
structuredRowDraft.structured = true;
const structuredResult = invalid.model.applyColumns(structuredDraft.drafts, structuredDraft.generation);
check("structured type conversion is rejected at the model boundary", !structuredResult.ok && JSON.stringify(invalid.state.rows) === invalidBefore && posted.length === 0);
check("parseGridNumber rejects non-finite values and handles blank, decimal and exponent", parseGridNumber(" ") === undefined && parseGridNumber("12abc") === undefined && parseGridNumber("Infinity") === undefined && parseGridNumber("3.14") === 3.14 && parseGridNumber("1e3") === 1000 && parseGridNumber(true) === 1);

console.log("\n== Edit Columns cancellation and outside changes do not apply drafts ==");
const canceled = createModel('[{"a":1}]');
const canceledDraft = canceled.model.beginColumnEdit()!;
canceledDraft.drafts[0].newKey = "renamed";
clearPosts();
check("unapplied draft cancellation leaves content and posts untouched", canceled.model.content === '[{"a":1}]' && posted.length === 0);
const stale = canceled.model.beginColumnEdit()!;
canceled.model.receiveContent('[{"a":2}]');
const staleResult = canceled.model.applyColumns(stale.drafts, stale.generation);
check("outside content change invalidates a stale draft", !staleResult.ok && canceled.state.rows[0].a === 2 && posted.length === 0);

console.log("\n== Reparse preserves custom captions for surviving keys ==");
const captions = createModel('[{"a":1,"b":2}]');
captions.state.columns = [
    { ...captions.model.snapshot.columns[1], name: "Custom B", width: 180, hidden: true },
    { ...captions.model.snapshot.columns[0], name: "Custom A", width: 140 },
];
captions.model.receiveContent('[{"a":3,"b":4,"c":5}]');
check("caption, width, hidden state and order survive reparse by key", captions.model.snapshot.columns[0].key === "b" && captions.model.snapshot.columns[0].name === "Custom B" && captions.model.snapshot.columns[0].width === 180 && captions.model.snapshot.columns[0].hidden === true && captions.model.snapshot.columns[1].name === "Custom A");

console.log("\n== Arbitrary keys remain own data properties ==");
const protoKey = createModel('[{"__proto__":"user-value","a":1}]');
const protoDraft = protoKey.model.beginColumnEdit()!;
protoDraft.drafts.find((column: any) => column.oldKey === "__proto__")!.newKey = "renamed-proto";
clearPosts();
const protoResult = protoKey.model.applyColumns(protoDraft.drafts, protoDraft.generation);
await flush();
check("renaming __proto__ preserves its value without changing the row prototype", protoResult.ok && protoKey.state.rows[0]["renamed-proto"] === "user-value" && Object.getPrototypeOf(protoKey.state.rows[0]) === Object.prototype && posted.length === 1);
