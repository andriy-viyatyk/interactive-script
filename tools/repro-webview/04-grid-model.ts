// GridViewModel row-id bookkeeping and CSV-option reload, driven headlessly.
(globalThis as any).document = { addEventListener() {}, createElement: () => ({ style: {}, setAttribute() {} }), head: { appendChild() {} }, getElementById: () => null, querySelector: () => null };
const posted: any[] = [];
(globalThis as any).window = { addEventListener() {}, removeEventListener() {}, vscode: { postMessage: (m: any) => posted.push(m) }, appInput: { viewType: "json", gridInput: { jsonData: [] } } };
const { gridViewModel: m } = await import("../../webview-ui/src/components/GridView/GridViewModel");

console.log("== Duplicate row ids after the file grows outside the grid ==");
m.updateGridData();                                   // file opened as []  -> maxRowId = 0
m.updateGridDataFromContent(JSON.stringify([{ n: "a" }, { n: "b" }, { n: "c" }])); // a script rewrites the file
const [added] = m.onAddRows(1);                       // user presses "+ add row"
console.log("ids now:", m.state.get().rows.map((r: any) => r["#intrnl-id"]));
m.editRow("n", added["#intrnl-id"], "typed into the NEW row");
console.log("rows after editing the new row:", JSON.stringify(m.state.get().rows.map((r: any) => r.n)));

console.log("\n== JSON root is an object: grid edit rewrites the file as an array ==");
(globalThis as any).window.appInput.gridInput.jsonData = { name: "pkg", version: "1.0.0" };
m.updateGridData(); m.editRow("version", "0", "1.0.1"); m.onDataChanged();
console.log("content sent to host:", JSON.stringify(posted.at(-1).data.content));

console.log("\n== JSON array of primitives ==");
(globalThis as any).window.appInput.gridInput.jsonData = [1, 2, 3];
m.updateGridData();
console.log("columns:", m.state.get().columns.length, " rows:", JSON.stringify(m.state.get().rows));
m.onAddRows(1); m.onDataChanged();
console.log("content sent to host after '+ add row':", JSON.stringify(posted.at(-1).data.content));

console.log("\n== Text editor sends a JSON object (e.g. user typing) ==");
try { m.updateGridDataFromContent('{"a":1}'); console.log("ok"); } catch (e: any) { console.log("throws:", e.message); }
