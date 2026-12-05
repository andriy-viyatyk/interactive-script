import { useMemo } from "react";
import { GridData } from "./types";
import { Column } from "../controls/AVGrid/avGridTypes";
import { GridColumn } from "../../../shared/commands/output-grid";
import SelectColumn from "../controls/AVGrid/SelectColumn";
import { csvToRecords, parseEditorCsv } from "../common/utils/csvUtils";
import { PackedGridArray, packedGridArrayType } from "../../../shared/PackedGridArray";

const charWidth = 8; // Approximate width of a character in pixels
const maxColumnWidth = 300; // Maximum column width in pixels

const newColumnTypes = () => ({
    stringCount: 0,
    numberCount: 0,
    booleanCount: 0,
})

function detectColumns(data: any[], withSelectColumn?: boolean, allRows = false): Column[] {
    const columnsMap = new Map<string, Column>();
    const columnTypes = new Map<string, ReturnType<typeof newColumnTypes>>();

    const checkRowColumns = (row: any) => {
        Object.keys(row).forEach((key) => {
            let column = columnsMap.get(key);
            if (!column) {
                column = {
                    name: key,
                    key,
                    width: 100,
                    resizible: true,
                    filterType: "options",
                };
                columnsMap.set(key, column);
                columnTypes.set(key, newColumnTypes())
            }
            const colTypes = columnTypes.get(key)!;
            const value = row[key];
            if (value !== null && value !== undefined) {
                const valueStr = String(value);
                const width = Math.min(
                    Math.max(
                        Number(column.width),
                        valueStr.length * charWidth + 20
                    ), // 20px for padding
                    maxColumnWidth
                );
                column.width = width;
                if (typeof value === 'string') {
                    colTypes.stringCount++;
                } else if (typeof value === 'number') {
                    colTypes.numberCount++;
                } else if (typeof value === 'boolean') {
                    colTypes.booleanCount++;
                } else {
                    colTypes.stringCount++;
                }
            }
        });
    }

    // check ~1000 rows to detect columns:
    // first 200, last 200 and 600 in the middle:
    const lastCheck = data.length - 200;
    const middleStep = Math.abs(Math.trunc((data.length - 400) / 600));
    data.forEach((row, idx) => {
        if (allRows || idx < 200 || idx >= lastCheck || middleStep === 0 || idx % middleStep === 0) {
            checkRowColumns(row);
        }
    });

    const columns = [...columnsMap.values()];
    columns.forEach(col => {
        const colTypes = columnTypes.get(col.key as string)!;
        if (colTypes.stringCount >= colTypes.numberCount) {
            if (colTypes.stringCount >= colTypes.booleanCount) {
                col.dataType = 'string';
            } else {
                col.dataType = 'boolean';
            }
        } else if (colTypes.numberCount >= colTypes.booleanCount) {
            col.dataType = 'number';
        } else {
            col.dataType = 'boolean';
        }
    })

    return withSelectColumn
        ? [SelectColumn, ...columns]
        : columns;
}

export const idColumnKey = "#intrnl-id";

export function getRowKey(row: any) {
    return row?.[idColumnKey] ?? "";
}

export function createIdColumn(data: any[]) {
    return data.map((row, index) => ({
        ...row,
        [idColumnKey]: index.toString(),
    }))
}

export function getGridData(
    jsonData: any,
    withSelectColumn?: boolean
): GridData {
    let columns: Column[] = [];
    let rows: any[] = [];

    if (jsonData) {
        if (Array.isArray(jsonData)) {
            columns = detectColumns(jsonData, withSelectColumn);
            rows = jsonData;
        } else if (jsonData instanceof Object && jsonData.type === packedGridArrayType) {
            jsonData = PackedGridArray.unpackArray(jsonData);
            columns = detectColumns(jsonData, withSelectColumn);
            rows = jsonData;
        } else if (jsonData instanceof Object) {
            columns = detectColumns([jsonData], withSelectColumn);
            rows = [jsonData];
        }
    }

    rows = createIdColumn(rows); 

    return { columns, rows };
}

export function removeIdColumn(rows?: readonly any[]): any[] | undefined {
    if (!rows) return rows;
    return rows.map((row) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { [idColumnKey]: _, ...rest } = row;
        return rest;
    });
}

export function getGridDataWithColumns(
    jsonData: any,
    columns?: GridColumn[],
    withSelectColumn?: boolean
): GridData {
    const gridData = getGridData(jsonData, withSelectColumn);

    let data = gridData;
    if (columns && columns.length) {
        let newColumns = columns.map((column) => {
            const existing = data.columns.find((c) => c.key === column.key);
            const c: Column = {
                ...(existing ?? {}),
                key: column.key,
                name: column.title ?? column.key,
                width: column.width ?? existing?.width ?? 100,
                dataType: column.dataType ?? existing?.dataType,
                options: column.options ?? existing?.options,
                resizible: true,
            };
            return c;
        });
        if (withSelectColumn) {
            newColumns = [SelectColumn, ...newColumns];
        }
        data = {
            ...data,
            columns: newColumns,
        };
    }
    return data;
}

export function getWorkingData(withColumns = false, delimiter = ","): GridData {
    const jsonData = window.appInput?.gridInput?.jsonData;
    const gridColumns = window.appInput?.gridInput?.gridColumns;
    const csvData = window.appInput?.gridInput?.csvData;
    const gridTitle = window.appInput?.gridInput?.gridTitle;
    const isCsv = !jsonData && Boolean(csvData);

    let preparedData = jsonData;
    if (isCsv && csvData) {
        preparedData = csvToRecords(csvData, withColumns, delimiter);
    }

    const gridData = getGridDataWithColumns(preparedData, gridColumns);
    gridData.isCsv = isCsv;
    gridData.title = gridTitle;
    return gridData;
}

function isPlainObject(value: unknown): value is Record<string, any> {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function validateRows(value: unknown): Record<string, any>[] {
    if (!Array.isArray(value) || !value.every(isPlainObject)) throw new Error("Not tabular JSON");
    return value;
}

function unpackEditorPacked(value: any): Record<string, any>[] {
    if (!isPlainObject(value) || value.type !== packedGridArrayType || !isPlainObject(value.map) || !Array.isArray(value.items)) {
        throw new Error("Not tabular JSON");
    }
    const map = value.map as Record<string, unknown>;
    if (!Object.entries(map).every(([key, mapped]) => key.length > 0 && typeof mapped === "string")) throw new Error("Not tabular JSON");
    for (const item of value.items) {
        if (!isPlainObject(item)) throw new Error("Not tabular JSON");
        for (const [key, packedValue] of Object.entries(item)) {
            if (typeof map[key] !== "string") throw new Error("Not tabular JSON");
            if (typeof packedValue === "string") {
                const tokens = packedValue.split(new RegExp("[-_/ :.,]"));
                if (tokens.some((token) => typeof map[token] !== "string")) throw new Error("Not tabular JSON");
            }
        }
    }
    try {
        return validateRows(PackedGridArray.unpackArray(value as { type: string; map: Record<string, string>; items: any[] }));
    } catch {
        throw new Error("Not tabular JSON");
    }
}

export function serializeEditorInitialJson(value: unknown): string {
    if (isPlainObject(value) && value.type === packedGridArrayType) {
        unpackEditorPacked(value);
    } else {
        validateRows(value);
    }
    const content = JSON.stringify(value);
    if (content === undefined) throw new Error("JSON parse error: missing initial JSON");
    return content;
}

export function parseEditorContent(
    content: string,
    isCsv: boolean,
    withColumns: boolean,
    delimiter: string,
    suppliedColumns?: GridColumn[]
): GridData {
    if (isCsv) {
        const parsed = parseEditorCsv(content, withColumns, delimiter);
        const inferred = parsed.columns.map((key): Column => ({
            key,
            name: key,
            width: 100,
            dataType: "string",
            resizible: true,
            filterType: "options",
        }));
        const withMetadata = suppliedColumns?.length
            ? inferred.map((column) => {
                  const supplied = suppliedColumns.find((item) => item.key === column.key);
                  return supplied ? { ...column, name: supplied.title ?? column.name, width: supplied.width ?? column.width, dataType: supplied.dataType ?? column.dataType, options: supplied.options, readonly: supplied.readonly ?? false, hidden: supplied.hidden ?? false } : column;
              })
            : inferred;
        const rows = withColumns
            ? parsed.rows
            : parsed.rows.map((record: any[]) => Object.fromEntries(record.map((value, index) => [String(index), value])));
        return { isCsv: true, rows, columns: withMetadata };
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(content);
    } catch (error) {
        throw new Error(`JSON parse error: ${error instanceof Error ? error.message : String(error)}`);
    }
    const rows = isPlainObject(parsed) && parsed.type === packedGridArrayType
        ? unpackEditorPacked(parsed as { type: string; map: Record<string, string>; items: any[] })
        : validateRows(parsed);
    const columns = inferEditorColumns(rows).map((column) => {
        const supplied = suppliedColumns?.find((item) => item.key === column.key);
        return supplied ? {
            ...column,
            name: supplied.title ?? column.name,
            width: supplied.width ?? column.width,
            dataType: supplied.dataType ?? column.dataType,
            options: supplied.options ?? column.options,
            readonly: supplied.readonly ?? column.readonly,
            hidden: supplied.hidden ?? column.hidden,
        } : column;
    });
    return { isCsv: false, rows, columns };
}

export function inferEditorColumns(rows: any[]): Column[] {
    return detectColumns(rows.map((row) => {
        return Object.fromEntries(Object.entries(row).filter(([key]) => key !== idColumnKey));
    }), false, true);
}

export function useGridData(
    jsonData: any,
    withSelectColumn?: boolean
): GridData {
    return useMemo(() => {
        return getGridData(jsonData, withSelectColumn);
    }, [jsonData, withSelectColumn]);
}

export function useGridDataWithColumns(
    jsonData: any,
    columns?: GridColumn[],
    withSelectColumn?: boolean,
): GridData {
    return useMemo(() => {
        return getGridDataWithColumns(jsonData, columns, withSelectColumn);
    }, [jsonData, columns, withSelectColumn]);
}

export function useWorkingData(withColumns = false, delimiter = ","): GridData {
    return useMemo(() => getWorkingData(withColumns, delimiter), [withColumns, delimiter]);
}

export function useGridColumns(
    columns?: GridColumn[],
): Column[] {
    return useMemo(() => {
        return (columns ?? []).map((column): Column => ({
            key: column.key,
            name: column.title ?? column.key,
            width: column.width ?? 100,
            dataType: column.dataType ?? "string",
            options: column.options,
            readonly: column.readonly ?? false,
            hidden: column.hidden ?? false,
            resizible: true,
        }));
    }, [columns]);
}
