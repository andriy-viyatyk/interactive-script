import { useMemo } from "react";
import type { GridData } from "./types";
import type { Column } from "../controls/AVGrid/avGridTypes";
import type { GridColumn } from "../../../shared/commands/output-grid";
import SelectColumn from "../controls/AVGrid/SelectColumn";
import { getScriptGridData, getRowKey, idColumnKey, removeIdColumn } from "../grid-columns";

export { getRowKey, idColumnKey, removeIdColumn };

function toGridColumn(column: ReturnType<typeof getScriptGridData>["columns"][number]): Column {
    return {
        key: column.key,
        name: column.name,
        width: column.width,
        dataType: column.dataType,
        options: column.options,
        hidden: column.hidden,
        readonly: column.readonly,
        resizible: true,
        filterType: "options",
    };
}

function getGridDataWithColumns(value: unknown, supplied?: GridColumn[], withSelectColumn = false): GridData {
    const data = getScriptGridData(value, supplied);
    const columns = data.columns.map(toGridColumn);
    if (withSelectColumn && !columns.some((column) => column.key === SelectColumn.key)) columns.unshift(SelectColumn);
    return { columns, rows: data.rows };
}

export function useGridDataWithColumns(value: unknown, columns?: GridColumn[], withSelectColumn?: boolean): GridData {
    return useMemo(() => getGridDataWithColumns(value, columns, withSelectColumn), [value, columns, withSelectColumn]);
}
