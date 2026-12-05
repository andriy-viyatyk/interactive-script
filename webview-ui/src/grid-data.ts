import { csvToRecords, recordsToCsv } from "av-grid";
import type { PackedGridData } from "../../shared/PackedGridArray";
import { PackedGridArray, packedGridArrayType } from "../../shared/PackedGridArray";
import type { GridColumn } from "../../shared/commands/output-grid";

export const idColumnKey = "#intrnl-id";

export type GridDataFormat = "json" | "csv";
export type GridDataColumn = {
    key: string;
    name: string;
    width: number;
    dataType: "string" | "number" | "boolean";
    options?: string[];
    hidden?: boolean;
    readonly?: boolean;
    numericText?: boolean;
};
export type CsvOptions = { withColumns: boolean; delimiter: string };
export type GridDataOptions = CsvOptions & { columns?: GridColumn[]; allRows?: boolean };

export class GridDataError extends Error {
    constructor(readonly kind: "json" | "not-tabular" | "csv", message: string) {
        super(message);
        this.name = "GridDataError";
    }
}

const charWidth = 8;
const maxColumnWidth = 300;

export function isNumericText(values: unknown[]): boolean {
    const nonblank = values.filter((value) => value !== null && value !== undefined && !(typeof value === "string" && value.trim() === ""));
    return nonblank.length > 0 && nonblank.every((value) => typeof value === "string" && Number.isFinite(Number(value)));
}

function isPlainObject(value: unknown): value is Record<string, any> {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function validateRows(value: unknown): Record<string, any>[] {
    if (!Array.isArray(value) || !value.every(isPlainObject)) throw new GridDataError("not-tabular", "Not tabular JSON");
    return value;
}

function unpackEditorPacked(value: unknown): Record<string, any>[] {
    if (!isPlainObject(value) || value.type !== packedGridArrayType || !isPlainObject(value.map) || !Array.isArray(value.items)) {
        throw new GridDataError("not-tabular", "Not tabular JSON");
    }
    const map = value.map as Record<string, unknown>;
    if (!Object.entries(map).every(([key, mapped]) => key.length > 0 && typeof mapped === "string")) {
        throw new GridDataError("not-tabular", "Not tabular JSON");
    }
    for (const item of value.items) {
        if (!isPlainObject(item)) throw new GridDataError("not-tabular", "Not tabular JSON");
        for (const [key, packedValue] of Object.entries(item)) {
            if (typeof map[key] !== "string") throw new GridDataError("not-tabular", "Not tabular JSON");
            if (typeof packedValue === "string") {
                const tokens = packedValue.split(new RegExp("[-_/ :.,]"));
                if (tokens.some((token) => typeof map[token] !== "string")) throw new GridDataError("not-tabular", "Not tabular JSON");
            }
        }
    }
    try {
        return validateRows(PackedGridArray.unpackArray(value as PackedGridData));
    } catch {
        throw new GridDataError("not-tabular", "Not tabular JSON");
    }
}

export function serializeEditorInitialJson(value: unknown): string {
    if (isPlainObject(value) && value.type === packedGridArrayType) unpackEditorPacked(value);
    else validateRows(value);
    const content = JSON.stringify(value);
    if (content === undefined) throw new GridDataError("json", "JSON parse error: missing initial JSON");
    return content;
}

function strictQuoteCheck(text: string, delimiter: string): void {
    if (delimiter.length !== 1 || delimiter === '"' || delimiter === "\r" || delimiter === "\n") {
        throw new GridDataError("csv", "CSV parse error: invalid delimiter");
    }
    let inQuotes = false;
    let closedQuote = false;
    let fieldStart = true;
    for (let index = 0; index < text.length; index++) {
        const character = text[index];
        if (inQuotes) {
            if (character === '"') {
                if (text[index + 1] === '"') index++;
                else { inQuotes = false; closedQuote = true; }
            }
            continue;
        }
        if (closedQuote) {
            if (character === delimiter) { closedQuote = false; fieldStart = true; }
            else if (character === "\r" || character === "\n") { closedQuote = false; fieldStart = true; }
            else throw new GridDataError("csv", "CSV parse error: invalid character after closing quote");
            continue;
        }
        if (character === '"') {
            if (!fieldStart) throw new GridDataError("csv", "CSV parse error: quote inside an unquoted field");
            inQuotes = true;
        } else if (character === delimiter || character === "\r" || character === "\n") {
            fieldStart = true;
        } else {
            fieldStart = false;
        }
    }
    if (inQuotes) throw new GridDataError("csv", "CSV parse error: unclosed quote");
}

function uniqueHeaderKeys(headers: string[], width: number): string[] {
    const reserved = new Set(headers.filter((header) => header.length > 0));
    const used = new Set<string>();
    const assign = (base: string, allowBase: boolean) => {
        let candidate = base;
        let suffix = 2;
        while (used.has(candidate) || (reserved.has(candidate) && !(allowBase && candidate === base))) candidate = `${base}_${suffix++}`;
        used.add(candidate);
        return candidate;
    };
    return Array.from({ length: width }, (_, index) => {
        const header = headers[index];
        return header ? assign(header, true) : assign(`column_${index + 1}`, false);
    });
}

function parseCsv(content: string, options: CsvOptions): { columns: GridDataColumn[]; rows: Record<string, string>[] } {
    strictQuoteCheck(content, options.delimiter);
    if (content.trim() === "") return { columns: [], rows: [] };
    let records: string[][];
    try {
        records = csvToRecords(content, false, options.delimiter) as string[][];
    } catch (error) {
        throw new GridDataError("csv", `CSV parse error: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!records.length) return { columns: [], rows: [] };
    const headers = options.withColumns ? records[0].map(String) : [];
    const width = Math.max(...records.map((record) => record.length));
    const keys = options.withColumns ? uniqueHeaderKeys(headers, width) : Array.from({ length: width }, (_, index) => String(index));
    const body = options.withColumns ? records.slice(1) : records;
    const rows = body.map((record) => {
        const row: Record<string, string> = {};
        record.forEach((value, index) => { row[keys[index]] = value; });
        return row;
    });
    return { columns: inferColumns(rows, true, true, keys).filter((column) => column.key !== idColumnKey), rows };
}

function sampledRows<T>(rows: T[], allRows: boolean): T[] {
    if (allRows || rows.length <= 1000) return rows;
    const lastCheck = rows.length - 200;
    const middleStep = Math.abs(Math.trunc((rows.length - 400) / 600));
    return rows.filter((_, index) => index < 200 || index >= lastCheck || middleStep === 0 || index % middleStep === 0);
}

function inferColumns(rows: Record<string, any>[], allRows: boolean, csv: boolean, discoveredKeys: string[] = []): GridDataColumn[] {
    const columns = new Map<string, GridDataColumn>();
    const votes = new Map<string, { string: number; number: number; boolean: number }>();
    const addColumn = (key: string) => {
        if (key === idColumnKey || columns.has(key)) return;
        columns.set(key, { key, name: key, width: 100, dataType: "string" });
        votes.set(key, { string: 0, number: 0, boolean: 0 });
    };
    discoveredKeys.forEach(addColumn);
    for (const row of sampledRows(rows, allRows)) {
        for (const key of Object.keys(row)) {
            addColumn(key);
            const column = columns.get(key);
            if (!column) continue;
            const value = row[key];
            if (value !== null && value !== undefined) {
                column.width = Math.min(Math.max(column.width, String(value).length * charWidth + 20), maxColumnWidth);
                const counts = votes.get(key)!;
                if (typeof value === "number") counts.number++;
                else if (typeof value === "boolean") counts.boolean++;
                else counts.string++;
            }
        }
    }
    for (const column of columns.values()) {
        const count = votes.get(column.key)!;
        if (csv) column.dataType = "string";
        else if (count.string >= count.number) column.dataType = count.string >= count.boolean ? "string" : "boolean";
        else column.dataType = count.number >= count.boolean ? "number" : "boolean";
        const values = sampledRows(rows, allRows).flatMap((row) => Object.prototype.hasOwnProperty.call(row, column.key) ? [row[column.key]] : []);
        if (isNumericText(values)) column.numericText = true;
    }
    return [...columns.values()];
}

function applyMetadata(columns: GridDataColumn[], supplied?: GridColumn[], keepOnlyDiscovered = true): GridDataColumn[] {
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

export function parse(content: string, format: GridDataFormat, options: GridDataOptions): { columns: GridDataColumn[]; rows: Record<string, any>[] } {
    if (format === "csv") {
        const parsed = parseCsv(content, options);
        return { ...parsed, columns: applyMetadata(parsed.columns, options.columns) };
    }
    let value: unknown;
    try {
        value = content === "" ? [] : JSON.parse(content);
    } catch (error) {
        throw new GridDataError("json", `JSON parse error: ${error instanceof Error ? error.message : String(error)}`);
    }
    let rows: Record<string, any>[];
    try {
        rows = isPlainObject(value) && value.type === packedGridArrayType ? unpackEditorPacked(value) : validateRows(value);
    } catch (error) {
        if (error instanceof GridDataError) throw error;
        throw new GridDataError("not-tabular", "Not tabular JSON");
    }
    const columns = inferColumns(rows, options.allRows ?? true, false);
    return { columns: applyMetadata(columns, options.columns), rows };
}

export function serialize(rows: readonly Record<string, any>[], columns: readonly GridDataColumn[], format: GridDataFormat, options: CsvOptions): string {
    if (format === "json") return JSON.stringify(removeIdColumn(rows), null, 4);
    const keys = columns.map((column) => column.key).filter((key) => key !== idColumnKey);
    return recordsToCsv(removeIdColumn(rows) ?? [], keys, { header: options.withColumns, delimiter: options.delimiter });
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
    try {
        const number = Number(value);
        return Number.isNaN(number) ? null : number;
    } catch {
        return null;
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
