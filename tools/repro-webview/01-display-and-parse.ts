// Pure-logic checks against the real sources.
import { formatDispayValue, defaultValidate, defaultCompare, filterRows } from "../../webview-ui/src/controls/AVGrid/avGridUtils";
import { parseNumber } from "../../webview-ui/src/common/utils/parseUtils";

const show = (label: string, v: unknown) => console.log(label.padEnd(58), JSON.stringify(v));

console.log("== B7: DataCell renders formatDispayValue(value, column.displayFormat) ==");
show("formatDispayValue(0)            (number cell = 0)", formatDispayValue(0));
show("formatDispayValue(42)", formatDispayValue(42));
show("formatDispayValue(false)", formatDispayValue(false));
show("formatDispayValue({a:1})        (nested object)", formatDispayValue({ a: 1 }));
show("formatDispayValue([1,2])        (array)", formatDispayValue([1, 2]));
const searchRows = [
    { label: "zero", value: 0 },
    { label: "five", value: 5 },
    { label: "false", value: false },
    { label: "null", value: null },
    { label: "empty", value: "" },
];
const searchColumns = [{ key: "value", name: "value" }] as any;
show('filterRows search "0" matching labels', filterRows(searchRows, searchColumns, "0").map((row) => row.label));

console.log("\n== B: number column edit commit (defaultValidate) ==");
const numCol = { key: "n", name: "n", dataType: "number" } as any;
show("defaultValidate(number, '')     (user cleared the cell)", defaultValidate(numCol, {}, ""));
show("defaultValidate(number, '  ')", defaultValidate(numCol, {}, "  "));
show("defaultValidate(number, undefined) (Delete key)", defaultValidate(numCol, {}, undefined));
const boolCol = { key: "b", name: "b", dataType: "boolean" } as any;
show("defaultValidate(boolean, undefined) (Delete key)", defaultValidate(boolCol, {}, undefined));

console.log("\n== B: Edit Columns -> change type to number (parseNumber) ==");
show("parseNumber('3.14')", parseNumber("3.14"));
show("parseNumber('12abc')", parseNumber("12abc"));
show("parseNumber('1e3')", parseNumber("1e3"));

console.log("\n== B: sorting CSV values (all strings) ==");
const rows = ["10", "9", "100", "2"].map(v => ({ v }));
show("sorted asc by defaultCompare('v')", [...rows].sort(defaultCompare("v")).map(r => r.v));
const mixed = [{ v: 5 }, { v: "a" }, { v: 1 }, { v: "b" }, { v: 3 }];
show("mixed number/string column sorted asc", [...mixed].sort(defaultCompare("v")).map(r => r.v));
