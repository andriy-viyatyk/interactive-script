// CSV round-trip checks using the real csvUtils / useGridData / avGridUtils.
import { csvToRecords, recordsToCsv } from "../../webview-ui/src/common/utils/csvUtils";
import { getGridData, createIdColumn } from "../../webview-ui/src/components/useGridData";
import { rowsToCsvText } from "../../webview-ui/src/controls/AVGrid/avGridUtils";

const show = (label: string, v: unknown) => console.log(label.padEnd(50), JSON.stringify(v));
const origErr = console.error; console.error = (e: any) => origErr("   [console.error]", e?.message ?? e);

console.log("== Ragged CSV (one row has a missing trailing field) ==");
const ragged = "name,age,city\nAnn,30,Kyiv\nBob,25\n";
show("csvToRecords(ragged, false, ',')", csvToRecords(ragged, false, ","));
show("csvToRecords(ragged, true, ',')", csvToRecords(ragged, true, ","));
// what GridViewModel.getCsvContent writes when columns are []:
show("rowsToCsvText(rows=[{}], columns=[])  -> content", rowsToCsvText([{}], [], false, ",") ?? "");

console.log("\n== External edit adds a column; grid keeps old columns; next grid edit saves ==");
const v1 = "a,b\n1,2\n3,4\n";
const v1Data = getGridData(csvToRecords(v1, false, ","));
const columns = v1Data.columns; // GridViewModel.state.columns (never recomputed by updateGridDataFromContent)
const v2 = "a,b,c\n1,2,X\n3,4,Y\n"; // user adds column c in the text editor
let rows = createIdColumn(csvToRecords(v2, false, ",")); // updateGridDataFromContent
rows[1] = { ...rows[1], "0": "1-edited" }; // any grid edit
show("content written back by onDataChanged", rowsToCsvText(rows, columns, false, ","));

console.log("\n== Header row with duplicate names (First row is header) ==");
show("csvToRecords('x,x\n1,2', true, ',')", csvToRecords("x,x\n1,2\n", true, ","));

console.log("\n== Delete all rows of a CSV ==");
show("rowsToCsvText([], columns, true, ',') -> ''", rowsToCsvText([], columns, true, ",") ?? "");

console.log("\n== Copy single empty cell: columnDisplayValue returns undefined; toClipboard(String(undefined)) ==");
show("String(undefined) (what writeText receives)", String(undefined));

console.log("\n== recordsToCsv with a header named 'undefined' mapping ==");
show("recordsToCsv([{a:1}], [undefined])", recordsToCsv([{ a: 1 }], [undefined]));
