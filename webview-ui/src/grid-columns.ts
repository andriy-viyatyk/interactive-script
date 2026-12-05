// Keep this module free of av-grid imports so Script UI callers do not load the editor grid bundle.
import type { PackedGridData } from "../../shared/PackedGridArray";
import { PackedGridArray, packedGridArrayType } from "../../shared/PackedGridArray";
import type { GridColumn } from "../../shared/commands/output-grid";

export const idColumnKey = "#intrnl-id";

export type GridDataColumn = {
    key: string;
    name: string;
    width: number;
    dataType: "string" | "number" | "boolean";
    options?: string[];
    hidden?: boolean;
    readonly?: boolean;
    numericText?: boolean;
    containsStructuredValue?: boolean;
};
export type GridIdentity = "internal" | "external";

const charWidth = 8;
const maxColumnWidth = 300;

export function isPlainObject(value: unknown): value is Record<string, any> {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

export function isNumericText(values: unknown[]): boolean {
    const nonblank = values.filter((value) => value !== null && value !== undefined && !(typeof value === "string" && value.trim() === ""));
    return nonblank.length > 0 && nonblank.every((value) => typeof value === "string" && Number.isFinite(Number(value)));
}

export function sampledRows<T>(rows: T[], allRows: boolean): T[] {
    if (allRows || rows.length <= 1000) return rows;
    const lastCheck = rows.length - 200;
    const middleStep = Math.abs(Math.trunc((rows.length - 400) / 600));
    return rows.filter((_, index) => index < 200 || index >= lastCheck || middleStep === 0 || index % middleStep === 0);
}

export function inferColumns(rows: Record<string, any>[], allRows: boolean, csv: boolean, discoveredKeys: string[] = [], identity: GridIdentity = "internal"): GridDataColumn[] {
    const columns = new Map<string, GridDataColumn>();
    const votes = new Map<string, { string: number; number: number; boolean: number; numericText: boolean; sawText: boolean; structured: boolean }>();
    const addColumn = (key: string) => {
        if ((identity !== "external" && key === idColumnKey) || columns.has(key)) return;
        columns.set(key, { key, name: key, width: 100, dataType: "string" });
        votes.set(key, { string: 0, number: 0, boolean: 0, numericText: true, sawText: false, structured: false });
    };
    discoveredKeys.forEach(addColumn);
    const consideredRows = sampledRows(rows, allRows);
    for (const row of consideredRows) {
        for (const key of Object.keys(row)) {
            addColumn(key);
            const column = columns.get(key);
            if (!column) continue;
            const value = row[key];
            const counts = votes.get(key)!;
            if (value !== null && typeof value === "object") counts.structured = true;
            if (value !== null && value !== undefined) {
                const widthText = typeof value === "object" ? "" : String(value);
                column.width = Math.min(Math.max(column.width, widthText.length * charWidth + 20), maxColumnWidth);
                if (typeof value === "number") counts.number++;
                else if (typeof value === "boolean") counts.boolean++;
                else {
                    counts.string++;
                    if (typeof value === "string" && value.trim() !== "") {
                        counts.sawText = true;
                        if (!Number.isFinite(Number(value))) counts.numericText = false;
                    }
                }
                if (typeof value !== "string") counts.numericText = false;
            }
        }
    }
    for (const column of columns.values()) {
        const count = votes.get(column.key)!;
        if (csv) column.dataType = "string";
        else if (count.string >= count.number) column.dataType = count.string >= count.boolean ? "string" : "boolean";
        else column.dataType = count.number >= count.boolean ? "number" : "boolean";
        if (count.sawText && count.numericText) column.numericText = true;
        if (allRows && count.structured) column.containsStructuredValue = true;
    }
    return [...columns.values()];
}

export function applyMetadata(columns: GridDataColumn[], supplied?: GridColumn[], keepOnlyDiscovered = true): GridDataColumn[] {
    if (!supplied?.length) return columns;
    if (!keepOnlyDiscovered) {
        return supplied.map((metadata) => {
            const inferred = columns.find((column) => column.key === metadata.key);
            return {
                key: metadata.key,
                name: metadata.title ?? inferred?.name ?? metadata.key,
                width: metadata.width ?? inferred?.width ?? 100,
                dataType: metadata.dataType ?? inferred?.dataType ?? "string",
                options: metadata.options ?? inferred?.options,
                hidden: metadata.hidden ?? false,
                readonly: metadata.readonly ?? false,
                ...(inferred?.numericText ? { numericText: true } : {}),
            };
        });
    }
    return columns.map((column) => {
        const metadata = supplied.find((item) => item.key === column.key);
        return metadata ? { ...column, name: metadata.title ?? column.name, width: metadata.width ?? column.width, dataType: metadata.dataType ?? column.dataType, options: metadata.options ?? column.options, hidden: metadata.hidden ?? column.hidden, readonly: metadata.readonly ?? column.readonly } : column;
    });
}

export function getRowKey(row: any): string { return row?.[idColumnKey] ?? ""; }

export function removeIdColumn(rows?: readonly any[]): any[] | undefined {
    if (!rows) return rows;
    return rows.map((row) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { [idColumnKey]: _, ...rest } = row;
        return rest;
    });
}

export function assignRowIds(rows: readonly Record<string, any>[], nextId = 0): { rows: Record<string, any>[]; nextId: number } {
    const highest = rows.reduce((maximum, row) => {
        const value = Number(row[idColumnKey]);
        return Number.isFinite(value) ? Math.max(maximum, value) : maximum;
    }, nextId - 1);
    let id = Math.max(nextId, highest + 1);
    const assigned = rows.map((row) => ({ ...row, [idColumnKey]: String(id++) }));
    return { rows: assigned, nextId: id };
}

export function blankToUndefined(value: unknown): number | undefined | null {
    if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) return undefined;
    return parseGridNumber(value) ?? null;
}

export function parseGridNumber(value: unknown): number | undefined {
    if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) return undefined;
    try {
        const number = Number(value);
        return Number.isFinite(number) ? number : undefined;
    } catch {
        return undefined;
    }
}

export function numericTextSortValue(value: unknown): unknown {
    if (typeof value !== "string" || value.trim() === "") return value;
    const number = Number(value);
    return Number.isFinite(number) ? number : value;
}

export function normalizeScriptRows(value: unknown): Record<string, any>[] {
    if (!value) return [];
    if (Array.isArray(value)) return value.filter(isPlainObject);
    if (isPlainObject(value) && value.type === packedGridArrayType) {
        try { return PackedGridArray.unpackArray(value as PackedGridData).filter(isPlainObject); } catch { return []; }
    }
    return isPlainObject(value) ? [value] : [];
}

export function getScriptGridData(value: unknown, supplied?: GridColumn[]) {
    const sourceRows = normalizeScriptRows(value);
    const inferred = inferColumns(sourceRows, false, false);
    const columns = applyMetadata(inferred, supplied, false);
    const assigned = assignRowIds(removeIdColumn(sourceRows) ?? []);
    return { columns, rows: assigned.rows, nextId: assigned.nextId };
}

/** Script UI rows keep identity outside the row so user data can safely contain #intrnl-id. */
export function getExternalScriptGridData(value: unknown, supplied?: GridColumn[]) {
    const sourceRows = normalizeScriptRows(value).map((row) => ({ ...row }));
    const columns = applyMetadata(inferColumns(sourceRows, false, false, [], "external"), supplied, false);
    return { columns, rows: sourceRows };
}
