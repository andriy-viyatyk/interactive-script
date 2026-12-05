import { csvToRecords, recordsToCsv } from "av-grid";
import type { PackedGridData } from "../../shared/PackedGridArray";
import { PackedGridArray, packedGridArrayType } from "../../shared/PackedGridArray";
import type { GridColumn } from "../../shared/commands/output-grid";
import { applyMetadata, idColumnKey, inferColumns, isPlainObject, removeIdColumn, type GridDataColumn, type GridIdentity } from "./grid-columns";

export {
    applyMetadata, assignRowIds, blankToUndefined, getRowKey, getScriptGridData, idColumnKey, parseGridNumber,
    inferColumns, isNumericText, isPlainObject, normalizeScriptRows, numericTextSortValue,
    removeIdColumn, sampledRows,
} from "./grid-columns";
export type { GridDataColumn, GridIdentity } from "./grid-columns";

export type GridDataFormat = "json" | "csv";
export type CsvOptions = { withColumns: boolean; delimiter: string };
export type GridDataOptions = CsvOptions & { columns?: GridColumn[]; allRows?: boolean; identity?: GridIdentity };
export type GridSerializeOptions = CsvOptions & { identity?: GridIdentity };

export class GridDataError extends Error {
    constructor(readonly kind: "json" | "not-tabular" | "csv", message: string) {
        super(message);
        this.name = "GridDataError";
    }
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

function parseCsv(content: string, options: CsvOptions, identity: GridIdentity): { columns: GridDataColumn[]; rows: Record<string, string>[] } {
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
    let width = 0;
    for (const record of records) if (record.length > width) width = record.length;
    const keys = options.withColumns ? uniqueHeaderKeys(headers, width) : Array.from({ length: width }, (_, index) => String(index));
    const body = options.withColumns ? records.slice(1) : records;
    const rows = body.map((record) => {
        const row: Record<string, string> = {};
        record.forEach((value, index) => { row[keys[index]] = value; });
        return row;
    });
    return { columns: inferColumns(rows, true, true, keys, identity), rows };
}

export function parse(content: string, format: GridDataFormat, options: GridDataOptions): { columns: GridDataColumn[]; rows: Record<string, any>[] } {
    if (format === "csv") {
        const parsed = parseCsv(content, options, options.identity ?? "internal");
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
    const columns = inferColumns(rows, options.allRows ?? true, false, [], options.identity ?? "internal");
    return { columns: applyMetadata(columns, options.columns), rows };
}

export function serialize(rows: readonly Record<string, any>[], columns: readonly GridDataColumn[], format: GridDataFormat, options: GridSerializeOptions): string {
    const external = options.identity === "external";
    if (format === "json") return JSON.stringify(external ? rows : removeIdColumn(rows), null, 4);
    const keys = columns.map((column) => column.key).filter((key) => external || key !== idColumnKey);
    return recordsToCsv(external ? rows : removeIdColumn(rows) ?? [], keys, { header: options.withColumns, delimiter: options.delimiter });
}
