// GridViewModel behavior repro; this is an executable scenario script, not a test framework.
(globalThis as any).document = { addEventListener() {}, createElement: () => ({ style: {}, setAttribute() {} }), head: { appendChild() {} }, getElementById: () => null, querySelector: () => null };
const posted: any[] = [];
(globalThis as any).window = {
    addEventListener() {}, removeEventListener() {}, vscode: { postMessage: (message: any) => posted.push(message) },
    appInput: { viewType: "json", gridInput: { jsonData: [] } },
};
const { gridViewModel: m } = await import("../../webview-ui/src/components/GridView/GridViewModel");
const { PackedGridArray } = await import("../../shared/PackedGridArray");
const check = (label: string, condition: boolean) => {
    if (!condition) throw new Error(`FAILED: ${label}`);
    console.log(`${label}: passed`);
};
const clearPosts = () => { posted.length = 0; };
const ids = () => m.state.get().rows.map((row: any) => Number(row["#intrnl-id"]));
const uniqueIncreasing = (values: number[]) => values.every((value, index) => index === 0 || value > values[index - 1]) && new Set(values).size === values.length;

console.log("== Monotonic ids across outside growth, shrink and reparse ==");
m.updateGridData();
m.updateGridDataFromContent(JSON.stringify([{ n: "a" }, { n: "b" }, { n: "c" }]));
const [added] = m.onAddRows(1);
console.log("ids now:", ids().map(String));
m.editRow("n", added["#intrnl-id"], "typed into the NEW row");
console.log("rows after editing the new row:", JSON.stringify(m.state.get().rows.map((row: any) => row.n ?? "")));
check("initial row ids are distinct and increasing", uniqueIncreasing(ids()));
const beforeReparse = Math.max(...ids());
m.updateGridDataFromContent('[{"n":"short"}]');
m.updateGridDataFromContent('[{"n":"a"},{"n":"b"},{"n":"c"}]');
check("ids remain unique and increasing after growth, shrink and reparse", uniqueIncreasing(ids()) && ids()[0] > beforeReparse);

console.log("\n== Invalid JSON preserves last good rows and blocks writes ==");
const goodRows = JSON.stringify(m.state.get().rows.map(({ ["#intrnl-id"]: _id, ...row }: any) => row));
clearPosts();
m.updateGridDataFromContent("{");
m.onDataChanged();
check("invalid JSON preserves last good rows and sends zero posts", m.state.get().rows.length === 3 && posted.length === 0 && m.state.get().error.startsWith("JSON parse error:"));
m.updateGridDataFromContent(goodRows);
check("valid text restores editing", !m.state.get().error && m.state.get().rows.length === 3);

console.log("\n== Object roots and primitive arrays are refused ==");
for (const text of ['{"name":"pkg"}', "[1,2,3]"]) {
    clearPosts();
    m.updateGridDataFromContent(text);
    m.onAddRows(1);
    m.onDataChanged();
    console.log(`posts: ${posted.length}; error: ${m.state.get().error}`);
    check("non-tabular JSON sends zero posts", posted.length === 0 && m.state.get().error === "Not tabular JSON");
}
clearPosts();
m.updateGridDataFromContent('{"a":1}');
console.log("external object text:", `ok; posts: ${posted.length}; error: ${m.state.get().error}`);
check("external object text is rejected safely", posted.length === 0 && m.state.get().error === "Not tabular JSON");

console.log("\n== Packed JSON validation ==");
const packer = new PackedGridArray();
packer.addItems([{ city: "Kyiv", count: 2 }]);
const packedText = JSON.stringify(packer.result);
m.updateGridDataFromContent(packedText);
check("packed data is accepted", !m.state.get().error && m.state.get().rows[0].city === "Kyiv");
const badPacked = JSON.stringify({ ...packer.result, items: [{ missing: "unknown" }] });
m.updateGridDataFromContent(badPacked);
check("malformed packed data is rejected", m.state.get().error === "Not tabular JSON");

console.log("\n== CSV edits survive option changes and outside edits ==");
const setCsv = (content: string, withColumns = true) => {
    (globalThis as any).window.appInput.viewType = "grid";
    m.state.update((state: any) => { state.isCsv = true; state.withColumns = withColumns; state.delimiter = ","; state.error = ""; state.filters = []; });
    m.updateGridDataFromContent(content);
};
setCsv("name,age\nAnn,30\nBob,25\n");
clearPosts();
m.editRow("age", m.state.get().rows[0]["#intrnl-id"], "99");
m.onDataChanged();
check("first CSV grid edit sends one post", posted.length === 1);
m.setDelimiter(";");
m.setDelimiter(",");
m.toggleWithColumns();
m.toggleWithColumns();
check("CSV option changes send no posts", posted.length === 1);
clearPosts();
m.editRow("age", m.state.get().rows[1]["#intrnl-id"], "7");
m.onDataChanged();
check("second CSV grid edit sends one post", posted.length === 1);
check("CSV edits survive both option changes", m.lastContent.includes("Ann,99") && m.lastContent.includes("Bob,7"));
setCsv("name,age,city\nAnn,99,Kyiv\nBob,7,Lviv\n");
clearPosts();
m.setDelimiter(";");
m.setDelimiter(",");
check("CSV outside edit and option changes send zero posts", posted.length === 0 && m.state.get().rows[0].city === "Kyiv" && m.state.get().rows[1].age === "7");

console.log("\n== Schema changes clear filters, focus and sorting ==");
const gridState: any = { sortColumn: { key: "age", direction: "asc" } };
m.gridRef = {
    state: {
        get: () => ({ ...gridState, columns: m.state.get().columns }),
        update: (update: (state: any) => void) => { update(gridState); if (!gridState.sortColumn) m.gridRef.data.rowCompare = undefined; },
    },
    data: { rowCompare: () => 0 },
} as any;
m.state.update((state: any) => {
    state.filters = [{ columnKey: "age", columnName: "age", type: "options" }];
    state.focus = { rowKey: m.state.get().rows[0]["#intrnl-id"], columnKey: "age", isDragging: false };
});
m.updateGridDataFromContent("name,age\nAnn,99\nBob,7\n");
check("schema changes clear filters, focus and the grid sort key", m.state.get().filters.length === 0 && !m.state.get().focus && gridState.sortColumn === undefined);
check("grid sort comparison is cleared with its sort key", m.gridRef.data.rowCompare === undefined);
m.gridRef = undefined;

console.log("\n== CSV parse errors retain rows and recover ==");
const csvGoodRows = m.state.get().rows.length;
clearPosts();
m.updateGridDataFromContent('name,age\n"unterminated,2');
m.onDataChanged();
check("invalid CSV preserves last good rows and sends zero posts", m.state.get().rows.length === csvGoodRows && posted.length === 0 && m.state.get().error.startsWith("CSV parse error:"));
m.updateGridDataFromContent("name,age\nNew,4\n");
check("valid CSV recovers after parse error", !m.state.get().error && m.state.get().rows[0].name === "New");

console.log("\n== Empty CSV has no schema and cannot serialize ==");
setCsv("");
clearPosts();
const noSchemaRows = m.onAddRows(1);
m.onDataChanged();
console.log("no-column add rows:", noSchemaRows.length, "posts:", posted.length);
check("empty CSV blocks add and writes", noSchemaRows.length === 0 && posted.length === 0 && m.state.get().columns.length === 0);
