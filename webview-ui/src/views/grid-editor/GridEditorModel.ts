import type { GridColumn } from "../../../../shared/commands/output-grid";
import type { ViewMessage } from "../../../../shared/ViewMessage";
import type { Column } from "av-grid";
import { gridEditorChangedCommand, gridEditorSaveAsCommand } from "../../../../shared_internal/grid-editor-commands";
import {
    parse, serialize, serializeEditorInitialJson,
    type CsvOptions, type GridDataColumn, type GridDataFormat,
} from "../../grid-data";
import { applyColumnDrafts, createColumnDrafts, type ApplyColumnsResult, type EditColumnDraft } from "./EditColumnsModel";

export interface GridEditorInput {
    initialDocument?: { content: string; isCsv: boolean };
    appInput?: {
        viewType?: string;
        gridInput?: { isCsv?: boolean; csvData?: string; jsonData?: unknown; gridColumns?: GridColumn[] };
    };
}

export interface GridEditorPort {
    getRows(): readonly Record<string, any>[];
    getColumns(): Column<Record<string, any>>[];
    setRows(rows: readonly Record<string, any>[]): void;
    setColumns(columns: GridDataColumn[]): void;
    clearFilters(): void;
    setSort(sort: undefined): void;
    clearFocus(): void;
    setOptions(options: { editable: boolean; canAddRows: boolean; canDeleteRows: boolean }): void;
}

export interface GridEditorSnapshot {
    rows: Record<string, any>[];
    columns: GridDataColumn[];
    error: string;
    isCsv: boolean;
    withColumns: boolean;
    delimiter: string;
    lastContent: string;
    writable: boolean;
}

export class GridEditorModel {
    private rows: Record<string, any>[] = [];
    private columns: GridDataColumn[] = [];
    private readonly rowKeys = new WeakMap<object, string>();
    private nextKey = 0;
    private grid?: GridEditorPort;
    private gridColumns?: GridColumn[];
    private error = "";
    private dirty = false;
    private disposed = false;
    private generation = 0;
    private saveQueued = false;
    private lastContent = "";
    private isCsv = false;
    private withColumns = false;
    private delimiter = ",";
    private serializationCount = 0;

    constructor(
        private readonly postMessage: (message: ViewMessage<any, string>) => void,
        private readonly notify: (snapshot: GridEditorSnapshot) => void,
        input: GridEditorInput,
    ) {
        const gridInput = input.appInput?.gridInput;
        this.gridColumns = gridInput?.gridColumns;
        this.isCsv = input.initialDocument?.isCsv ?? gridInput?.isCsv ?? (
            gridInput?.csvData !== undefined || (gridInput?.jsonData === undefined && input.appInput?.viewType === "grid")
        );
        if (input.initialDocument) {
            this.lastContent = input.initialDocument.content;
        } else if (this.isCsv) {
            this.lastContent = gridInput?.csvData ?? "";
        } else if (gridInput?.jsonData !== undefined) {
            try {
                this.lastContent = serializeEditorInitialJson(gridInput.jsonData);
            } catch (error) {
                this.error = error instanceof Error ? error.message : "JSON parse error";
                this.emit();
                return;
            }
        } else {
            this.error = "JSON parse error: missing initial JSON";
            this.emit();
            return;
        }
        this.parseContent();
    }

    get snapshot(): GridEditorSnapshot {
        return {
            rows: this.rows, columns: this.columns, error: this.error, isCsv: this.isCsv,
            withColumns: this.withColumns, delimiter: this.delimiter, lastContent: this.lastContent,
            writable: this.canWrite(),
        };
    }

    get serializeCount(): number { return this.serializationCount; }
    get content(): string { return this.lastContent; }
    get generationId(): number { return this.generation; }

    getRowKey = (row: Record<string, any>): string => {
        let key = this.rowKeys.get(row);
        if (!key) { key = `grid-row-${this.nextKey++}`; this.rowKeys.set(row, key); }
        return key;
    };

    newRow = (): Record<string, any> => {
        const row: Record<string, any> = {};
        this.getRowKey(row);
        return row;
    };

    attachGrid(grid: GridEditorPort): void { this.grid = grid; }

    private emit(): void {
        this.grid?.setOptions({ editable: this.canWrite(), canAddRows: this.canWrite(), canDeleteRows: this.canWrite() });
        this.notify(this.snapshot);
    }

    private canWrite(): boolean { return !this.disposed && !this.error && !(this.isCsv && !this.columns.length); }

    private liveColumns(): GridDataColumn[] {
        if (!this.grid) return this.columns;
        const metadata = new Map(this.columns.map((column) => [column.key, column]));
        return this.grid.getColumns().map((column) => ({
            ...metadata.get(String(column.key)),
            key: String(column.key), name: String(column.name ?? column.key),
            width: typeof column.width === "number" ? column.width : 100,
            dataType: column.dataType ?? "string", hidden: column.hidden,
        }));
    }

    private mergeColumns(fresh: GridDataColumn[], live: GridDataColumn[]): GridDataColumn[] {
        const byKey = new Map(fresh.map((column) => [column.key, column]));
        const merged: GridDataColumn[] = [];
        for (const current of live) {
            const next = byKey.get(current.key);
            if (!next) continue;
            byKey.delete(current.key);
            merged.push({ ...next, width: current.width, hidden: current.hidden, name: current.name });
        }
        for (const column of fresh) if (byKey.has(column.key)) merged.push(column);
        return merged;
    }

    private parseContent(): void {
        const previousKeys = this.columns.map((column) => column.key);
        const liveColumns = this.liveColumns();
        try {
            const parsed = parse(this.lastContent, this.isCsv ? "csv" : "json", {
                withColumns: this.withColumns, delimiter: this.delimiter, columns: this.gridColumns,
                allRows: true, identity: "external",
            });
            const columns = this.mergeColumns(parsed.columns, liveColumns);
            const nextKeys = columns.map((column) => column.key);
            const schemaChanged = previousKeys.length !== nextKeys.length || previousKeys.some((key, index) => key !== nextKeys[index]);
            this.rows = parsed.rows;
            this.columns = columns;
            this.error = "";
            if (this.grid) {
                this.grid.setRows(this.rows);
                this.grid.setColumns(this.columns);
                this.grid.clearFocus();
                if (schemaChanged) {
                    this.grid.clearFilters();
                    this.grid.setSort(undefined);
                }
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.error = this.isCsv && !message.startsWith("CSV parse error:") ? `CSV parse error: ${message}` : message;
        }
        this.emit();
    }

    receiveContent(content: string): void {
        if (content === this.lastContent) return;
        this.generation++;
        this.dirty = false;
        this.saveQueued = false;
        this.lastContent = content;
        this.parseContent();
    }

    setCsvOptions(options: Partial<CsvOptions>): void {
        if (this.dirty) this.save();
        if (options.withColumns !== undefined) this.withColumns = options.withColumns;
        if (options.delimiter !== undefined) this.delimiter = options.delimiter;
        this.parseContent();
    }

    markDirty(): boolean {
        if (!this.canWrite()) return false;
        if (this.dirty) return true;
        this.dirty = true;
        const generation = this.generation;
        this.saveQueued = true;
        queueMicrotask(() => {
            if (this.disposed || generation !== this.generation || !this.saveQueued) return;
            this.save();
        });
        return true;
    }

    beginColumnEdit(): { drafts: EditColumnDraft[]; generation: number } | undefined {
        if (!this.canWrite() || this.isCsv || !this.grid) return undefined;
        if (this.dirty) this.save();
        if (!this.canWrite()) return undefined;
        return { drafts: createColumnDrafts(this.liveColumns()), generation: this.generation };
    }

    applyColumns(drafts: readonly EditColumnDraft[], generation: number): ApplyColumnsResult {
        if (!this.canWrite() || this.isCsv || generation !== this.generation || !this.grid) {
            return { ok: false, error: "The document changed while columns were being edited" };
        }
        const result = applyColumnDrafts(this.grid.getRows(), this.columns, drafts);
        if (!result.ok) return result;
        this.columns = result.columns;
        this.grid.setColumns(this.columns);
        if (result.keysChanged) {
            this.grid.clearFilters();
            this.grid.setSort(undefined);
            this.grid.clearFocus();
        }
        this.markDirty();
        this.emit();
        return result;
    }

    private serializeRows(format = this.isCsv ? "csv" : "json", options: CsvOptions = { withColumns: this.withColumns, delimiter: this.delimiter }): string {
        const rows = this.grid?.getRows() ?? this.rows;
        this.serializationCount++;
        return serialize(rows, this.columns, format as GridDataFormat, { ...options, identity: "external" });
    }

    private save(): void {
        if (!this.dirty || !this.canWrite()) return;
        this.dirty = false;
        this.saveQueued = false;
        const content = this.serializeRows();
        this.lastContent = content;
        this.postMessage(gridEditorChangedCommand({ content }));
        this.emit();
    }

    saveAs(format: GridDataFormat): void {
        if (!this.canWrite()) return;
        const options = { withColumns: format === "csv" && (this.isCsv ? this.withColumns : true), delimiter: this.delimiter };
        this.postMessage(gridEditorSaveAsCommand({ content: this.serializeRows(format, options), format }));
    }

    dispose(): void { this.disposed = true; this.dirty = false; this.saveQueued = false; this.generation++; this.grid = undefined; }
}
