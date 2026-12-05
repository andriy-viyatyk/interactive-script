import { stringify } from "csv-stringify/browser/esm/sync";
import { parse } from "csv-parse/browser/esm/sync";

export function recordsToCsv(records: readonly any[], columns: Array<string | undefined>, options = {}): string {
    return stringify([...records], 
        {
            header: true, 
            columns: columns.map(col => col === undefined ? "undefined" : col), 
            cast: {
                boolean: (value: any) => ({value: value ? 'true': 'false', quote: false})
            },
            ...options,
        }
    );
}

export function csvToRecords(csv: string, withColumns = false, delimiter = '\t'): Array<any> {
    try{
        return parseEditorCsv(csv, withColumns, delimiter).rows;
    } catch (e){
        console.error(e);
        return [];
    }
}

export interface ParsedEditorCsv {
    rows: any[];
    columns: string[];
}

export function parseEditorCsv(csv: string, withColumns = false, delimiter = ','): ParsedEditorCsv {
    const records = parse(csv, {
        columns: false,
        skip_empty_lines: true,
        delimiter,
        relax_column_count: true,
    }) as string[][];
    if (!records.length) return { rows: [], columns: [] };

    const inputHeaders = withColumns ? records[0].map((header) => String(header ?? "")) : [];
    const reserved = new Set(inputHeaders.filter((header) => header.length > 0));
    const used = new Set<string>();
    const unique = (base: string, allowReservedFirst = false) => {
        let candidate = base;
        let suffix = 2;
        while (used.has(candidate) || (reserved.has(candidate) && !(allowReservedFirst && candidate === base && !used.has(candidate)))) {
            candidate = `${base}_${suffix++}`;
        }
        used.add(candidate);
        return candidate;
    };
    const width = Math.max(...records.map((record) => record.length));
    const columns = Array.from({ length: width }, (_, index) => {
        if (!withColumns) return String(index);
        const header = withColumns ? inputHeaders[index] : undefined;
        return header ? unique(header, true) : unique(`column_${index + 1}`);
    });
    const data = withColumns ? records.slice(1) : records;
    const rows = data.map((record) => {
        if (!withColumns) return record;
        const row: Record<string, string> = {};
        record.forEach((value, index) => { row[columns[index]] = value; });
        return row;
    });
    return { rows, columns };
}
