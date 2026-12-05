import { SetStateAction } from "react";
import { TModel } from "../../common/classes/model";
import { CellFocus, Column, TFilter } from "../../controls/AVGrid/avGridTypes";
import { resolveState } from "../../common/utils/utils";
import { TGlobalState } from "../../common/classes/state";
import { TOnGetFilterOptions } from "../../controls/AVGrid/filters/useFilters";
import { UiText, ViewMessage } from "../../../../shared/ViewMessage";
import { getRowKey, serializeEditorInitialJson, parse, serialize, assignRowIds } from "../../grid-data";
import type { GridDataColumn } from "../../grid-data";
import { defaultCompare, filterRows } from "../../controls/AVGrid/avGridUtils";
import { AVGridModel } from "../../controls/AVGrid/model/AVGridModel";
import {
    gridEditorChangedCommand,
    gridEditorSaveAsCommand,
    isGridEditorChangedCommand,
    isGridEditorCommand,
} from "../../../../shared_internal/grid-editor-commands";
import { GridColumn } from "../../../../shared/commands/output-grid";

const defaultGridViewState = {
    isCsv: false,
    columns: [] as Column[],
    rows: [] as any[],
    title: "" as UiText,
    focus: undefined as CellFocus | undefined,
    search: "",
    withColumns: false,
    delimiter: ",",
    filters: [] as TFilter[],
    error: "",
};

type GridViewState = typeof defaultGridViewState;

class GridViewModel extends TModel<GridViewState> {
    gridRef: AVGridModel<any> | undefined = undefined;
    maxRowId = 0;
    lastContent = "";
    initialized = false;
    private gridColumns: GridColumn[] | undefined;
    private gridTitle: UiText = "";
    private rowIndex = new Map<string, any>();
    private indexedRows: any[] | undefined;

    private ensureRowIndex = (rows: any[]) => {
        if (rows === this.indexedRows) return;
        this.rowIndex = new Map(rows.map((row) => [getRowKey(row), row]));
        this.indexedRows = rows;
    };

    sendMessage = (message: ViewMessage<any, string>) => window.vscode.postMessage(message);

    onWindowMessage = (event: MessageEvent<any>) => {
        const message = event.data as ViewMessage<any, string>;
        if (!message?.command || !isGridEditorCommand(message)) return;
        if (isGridEditorChangedCommand(message) && typeof message.data?.content === "string") {
            this.updateGridDataFromContent(message.data.content);
        }
    };

    setFocus = (focus?: SetStateAction<CellFocus | undefined>) => {
        this.state.update((s) => { s.focus = focus ? resolveState(focus, () => s.focus) : undefined; });
    };
    setSearch = (search: string) => this.state.update((s) => { s.search = search; });
    clearSearch = () => this.state.update((s) => { s.search = ""; });

    toggleWithColumns = () => {
        this.state.update((s) => { s.withColumns = !s.withColumns; });
        this.updateGridData();
    };
    setDelimiter = (delimiter: string) => {
        this.state.update((s) => { s.delimiter = delimiter || ","; });
        this.updateGridData();
    };
    setFilters = (value: SetStateAction<TFilter[]>) => {
        this.state.update((s) => { s.filters = resolveState(value, () => this.state.get().filters); });
    };

    private liveColumns = () => this.gridRef?.state.get().columns ?? this.state.get().columns;

    private mergeColumns = (fresh: Column[], live: Column[], isCsv: boolean) => {
        const freshByKey = new Map(fresh.map((column) => [String(column.key), column]));
        const retained = live.flatMap((column) => {
            const next = freshByKey.get(String(column.key));
            if (!next) return [];
            freshByKey.delete(String(column.key));
            return [{ ...next, ...column, key: next.key, name: isCsv ? String(next.key) : column.name }];
        });
        return [...retained, ...fresh.filter((column) => freshByKey.has(String(column.key)))];
    };

    private parseCurrentContent = () => {
        const { isCsv, withColumns, delimiter } = this.state.get();
        const live = this.liveColumns();
        try {
            const data = parse(this.lastContent, isCsv ? "csv" : "json", { withColumns, delimiter, columns: this.gridColumns, allRows: true });
            const assigned = assignRowIds(data.rows, this.maxRowId);
            const rows = assigned.rows;
            this.maxRowId = assigned.nextId;
            const mergedColumns = this.mergeColumns(data.columns, live, isCsv);
            const schemaChanged = JSON.stringify(live.map((column) => String(column.key))) !== JSON.stringify(mergedColumns.map((column) => String(column.key)));
            this.state.update((s) => {
                s.rows = rows;
                s.columns = mergedColumns;
                s.error = "";
                s.focus = undefined;
                if (schemaChanged) {
                    s.filters = [];
                }
            });
            if (schemaChanged) this.gridRef?.state.update((s) => { s.sortColumn = undefined; });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const formatted = isCsv && !message.startsWith("CSV parse error:")
                ? `CSV parse error: ${message}`
                : message;
            this.state.update((s) => { s.error = formatted; });
        }
    };

    updateGridData = () => {
        if (!this.initialized) {
            const input = window.appInput?.gridInput;
            const initialDocument = window.initialDocument;
            const isCsv = initialDocument ? initialDocument.isCsv : window.appInput?.viewType === "grid";
            this.gridColumns = input?.gridColumns;
            this.gridTitle = input?.gridTitle ?? "";
            this.state.update((s) => { s.isCsv = isCsv; s.title = this.gridTitle; });
            if (initialDocument) {
                this.lastContent = initialDocument.content;
            } else if (isCsv) {
                this.lastContent = input?.csvData ?? "";
            } else if (input?.jsonData !== undefined) {
                try {
                    this.lastContent = serializeEditorInitialJson(input.jsonData);
                } catch (error) {
                    this.initialized = true;
                    this.state.update((s) => { s.error = error instanceof Error ? error.message : "JSON parse error"; });
                    return;
                }
            } else {
                this.initialized = true;
                this.state.update((s) => { s.error = "JSON parse error: missing initial JSON"; });
                return;
            }
            this.initialized = true;
        }
        this.parseCurrentContent();
    };

    updateGridDataFromContent = (content?: string) => {
        if (typeof content !== "string") return;
        if (content === this.lastContent) return;
        this.lastContent = content;
        this.parseCurrentContent();
    };

    onGetOptions: TOnGetFilterOptions = (columns, filters, columnKey, search) => {
        const uniqueValues = new Set<any>();
        filterRows(this.state.get().rows, columns, search, filters?.filter((f) => f.columnKey !== columnKey))
            .forEach((row) => uniqueValues.add(row[columnKey]));
        const options = Array.from(uniqueValues);
        options.sort(defaultCompare());
        return options.map((value) => ({ value, label: value === undefined ? "(undefined)" : value === null ? "(null)" : value?.toString(), italic: value === undefined || value === null }));
    };

    get recordsCount() {
        const rows = this.state.get().rows.length;
        const visibleRows = this.gridRef?.data.rows.length ?? rows;
        return visibleRows === rows ? `[${rows} rows]` : `[${visibleRows} of ${rows} rows]`;
    }

    private blocked = () => Boolean(this.state.get().error);
    editRow = (columnKey: string, rowKey: string, value: any) => {
        if (this.blocked()) return;
        const state = this.state.get();
        this.ensureRowIndex(state.rows);
        const row = this.rowIndex.get(rowKey);
        if (!row) return;
        row[columnKey] = value;
        const rows = state.rows.slice();
        this.indexedRows = rows;
        this.state.set({ ...state, rows });
    };
    onAddRows = (count: number, insertIndex?: number) => {
        if (this.blocked() || (this.state.get().isCsv && !this.state.get().columns.length)) return [];
        const assigned = assignRowIds(Array.from({ length: count }, () => ({})), this.maxRowId);
        this.maxRowId = assigned.nextId;
        const newRows = assigned.rows;
        this.state.update((s) => { if (insertIndex !== undefined) s.rows.splice(insertIndex, 0, ...newRows); else s.rows.push(...newRows); });
        return newRows;
    };
    onDeleteRows = (rowKeys: string[]) => {
        if (this.blocked()) return;
        this.state.update((s) => { s.rows = s.rows.filter((row) => !rowKeys.includes(getRowKey(row))); });
    };

    private getCsvContent = (delimiter: string, withColumns: boolean) => {
        const { rows, columns } = this.state.get();
        return serialize(rows, columns as GridDataColumn[], "csv", { withColumns, delimiter });
    };
    private getJsonContent = () => serialize(this.state.get().rows, this.state.get().columns as GridDataColumn[], "json", { withColumns: false, delimiter: "," });
    onDataChanged = () => {
        if (this.blocked()) return;
        const state = this.state.get();
        const content = state.isCsv ? this.getCsvContent(state.delimiter, state.withColumns) : this.getJsonContent();
        if (content === undefined || (state.isCsv && !state.columns.length)) return;
        this.lastContent = content;
        this.sendMessage(gridEditorChangedCommand({ content }));
    };
    onUpdateRows = (updateFunc: (rows: any[]) => any[]) => {
        if (this.blocked()) {
            this.gridRef?.models.columns.updateColumns(() => this.state.get().columns);
            return;
        }
        const rows = this.state.get().rows;
        const updatedRows = updateFunc(rows);
        if (updatedRows !== rows) {
            this.state.update((s) => { s.rows = updatedRows; });
            this.onDataChanged();
        }
    };
    saveAsJson = () => {
        if (this.blocked() || (this.state.get().isCsv && !this.state.get().columns.length)) return;
        this.sendMessage(gridEditorSaveAsCommand({ content: this.getJsonContent(), format: "json" }));
    };
    saveAsCsv = () => {
        if (this.blocked()) return;
        const { delimiter, withColumns, isCsv, columns } = this.state.get();
        if (!columns.length) return;
        const content = this.getCsvContent(delimiter, isCsv ? withColumns : true);
        if (content !== undefined) this.sendMessage(gridEditorSaveAsCommand({ content, format: "csv" }));
    };
}

export const gridViewModel = new GridViewModel(new TGlobalState(defaultGridViewState, false));
