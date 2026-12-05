import type { CellFocus, Column, Filter, SortState } from "av-grid";
import type { AVGrid } from "av-grid";
import type { GridColumn } from "../../../../shared/commands/output-grid";
import { getExternalScriptGridData } from "../../grid-columns";
import type { EntryContext } from "./entry-types";

export type ScriptGridRow = Record<string, unknown>;
export interface ScriptGridState {
    rows: ScriptGridRow[];
    rowKeys: WeakMap<object, string>;
    nextKey: number;
    focus?: CellFocus<ScriptGridRow>;
    selectedKeys?: string[];
    hasSelection: boolean;
    search: string;
    filters: Filter[];
    sort?: SortState;
    scrollTop: number;
    scrollLeft: number;
    frozenHeight?: number;
}

export function createScriptGridState(context: EntryContext, rows: unknown): ScriptGridState {
    return context.getState("grid", {
        rows: getExternalScriptGridData(rows).rows,
        rowKeys: new WeakMap<object, string>(), nextKey: 0,
        hasSelection: false, search: "", filters: [], scrollTop: 0, scrollLeft: 0,
    });
}

export function rowKey(state: ScriptGridState, row: ScriptGridRow): string {
    let key = state.rowKeys.get(row);
    if (!key) { key = `script-row-${state.nextKey++}`; state.rowKeys.set(row, key); }
    return key;
}

export function mapScriptColumns(rows: ScriptGridRow[], supplied?: GridColumn[]): Column<ScriptGridRow>[] {
    const data = getExternalScriptGridData(rows, supplied);
    const present = new Set<string>();
    for (const row of rows) for (const key of Object.keys(row)) present.add(key);
    return data.columns.map((column): Column<ScriptGridRow> => ({
        key: column.key, name: column.name, width: column.width, dataType: column.dataType,
        options: column.options, hidden: column.hidden, readonly: column.readonly || column.containsStructuredValue,
        filterType: "options",
        ...((column.containsStructuredValue || !present.has(column.key)) ? {
            formatValue: (_gridColumn, row) => {
                const value = row[column.key];
                return value !== null && typeof value === "object" ? JSON.stringify(value) ?? "" : String(value ?? "");
            },
        } : {}),
    }));
}

export function copies(rows: readonly ScriptGridRow[] | undefined): ScriptGridRow[] | undefined {
    return rows?.map((row) => ({ ...row }));
}

export function tagRenderedRows(grid: AVGrid<ScriptGridRow>, host: HTMLElement, state: ScriptGridState): MutationObserver {
    const tag = () => {
        const visibleRows = grid.getVisibleRows();
        for (const cell of host.querySelectorAll<HTMLElement>("[data-type='data-cell'][data-row]")) {
            const row = visibleRows[Number(cell.dataset.row)];
            if (!row) continue;
            const key = rowKey(state, row);
            cell.dataset.scriptRowKey = key;
            if (cell.dataset.columnKey === "--select-column--") cell.dataset.scriptSelectKey = key;
        }
    };
    const observer = new MutationObserver(tag);
    observer.observe(grid.element, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-row", "data-column-key"] });
    tag();
    return observer;
}
