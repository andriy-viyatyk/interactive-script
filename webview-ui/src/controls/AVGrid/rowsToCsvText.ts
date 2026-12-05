// Kept apart from avGridUtils.ts so the Script UI's old React grid loads av-grid only on its first copy (with
// import()): av-grid is one ES module, and a static import here would pull the whole grid into the Script UI chunk
// now that the vanilla grid editor uses all of it. Deleted with controls/AVGrid/ in phase 8.
import { recordsToCsv } from "av-grid";
import { Column } from "./avGridTypes";
import { columnDisplayValue } from "./avGridUtils";

export function rowsToCsvText(
    rows?: any[],
    columns?: Column<any>[],
    withHeaders?: boolean,
    tabDelimeter?: boolean | string
): string | undefined {
    if (!columns?.length || !rows) return undefined;

    const processRow = (row: any) =>
        columns.reduce<{ [key: string]: any }>((acc, c) => {
            acc[String(c.key)] = columnDisplayValue(c, row);
            return acc;
        }, {});

    const records = [...rows.map((row) => processRow(row))];
    const columnKeys = columns.map((c) => String(c.key));

    const delimiter = tabDelimeter === true ? "\t" : tabDelimeter || ",";

    return recordsToCsv(records, columnKeys, {
        header: withHeaders,
        delimiter: delimiter,
    });
}
