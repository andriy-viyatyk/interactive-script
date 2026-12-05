import {
    AVGrid, defaultValidate, recordsToCsv, type Column, type FilterBar, type MenuItem,
} from "av-grid";
import { blankToUndefined, numericTextSortValue, type GridDataColumn } from "../../grid-columns";
import { isGridEditorChangedCommand } from "../../../../shared_internal/grid-editor-commands";
import { Checkbox } from "../../ui/checkbox";
import { createKitButton, createKitIconButton } from "../../ui/button";
import { h } from "../../ui/dom";
import { svgIcons } from "../../ui/icons";
import { showMenu } from "../../ui/menu";
import { PopoverView } from "../../ui/popover";
import { Radio } from "../../ui/radio";
import { TextField } from "../../ui/text-field";
import { View } from "../../ui/view";
import { GridEditorModel, type GridEditorPort, type GridEditorSnapshot } from "./GridEditorModel";
import { EditColumnsView } from "./EditColumnsView";
import { installGridClipboard } from "../../grid-clipboard";
import { copyFormatted } from "./formatted-copy";
import "./grid-editor.css";

type Row = Record<string, any>;

class GridEditorView extends View<void> {
    private model?: GridEditorModel;
    private grid?: AVGrid<Row>;
    private filterBar?: FilterBar<Row>;
    private search?: TextField;
    private clearSearch?: ReturnType<typeof createKitIconButton>;
    private count?: HTMLElement;
    private alert?: HTMLElement;
    private csvButton?: ReturnType<typeof createKitButton>;
    private copyButton?: ReturnType<typeof createKitIconButton>;
    private saveButton?: ReturnType<typeof createKitIconButton>;
    private columnsButton?: ReturnType<typeof createKitIconButton>;
    private columnsPopover?: EditColumnsView;
    private csvPopover?: PopoverView;
    private csvPopoverControls: View<any>[] = [];
    private searchTimer?: number;
    private searchValue = "";

    constructor(root: HTMLElement) { super(root, undefined); }

    protected onMount(): void {
        const toolbar = h("div", { className: "grid-editor-toolbar" });
        const jsonTools = h("div", { className: "grid-editor-json-tools", "data-name": "json-tools" });
        this.columnsButton = this.child(createKitIconButton(svgIcons.ColumnsIcon, () => this.openEditColumns(), { title: "Edit Columns" }));
        this.columnsButton.root.dataset.name = "edit-columns";
        jsonTools.append(this.columnsButton.mount());
        const spacer = h("div", { className: "grid-editor-spacer" });
        const filterSlot = h("div", { className: "grid-editor-filter-slot" });
        const error = h("div", { className: "grid-editor-error", role: "alert", hidden: true });
        const host = h("div", { className: "grid-editor-host" });
        this.count = h("span", { className: "grid-editor-count", "data-name": "row-count" }, "[0 rows]");
        this.alert = error;

        const searchIcon = createKitIconButton(svgIcons.SearchIcon, () => {}, { title: "Search", disabled: true });
        searchIcon.root.setAttribute("aria-hidden", "true");
        searchIcon.root.tabIndex = -1;
        this.clearSearch = createKitIconButton(svgIcons.CloseIcon, () => this.clearSearchValue(), { title: "Clear search" });
        this.clearSearch.root.hidden = true;
        this.search = this.child(new TextField({ value: "", placeholder: "Search", onInput: (value) => this.onSearch(value), endButtons: [searchIcon, this.clearSearch] }));
        this.search.root.dataset.name = "search";
        this.search.root.classList.add("grid-editor-search");
        this.csvButton = this.child(createKitButton("csv", () => this.openCsvOptions(), { title: "CSV options" }));
        this.csvButton.root.dataset.name = "csv-options";
        this.copyButton = this.child(createKitIconButton(svgIcons.CopyIcon, () => this.copyButton && this.openMenu(this.copyButton.root, this.copyItems()), { title: "Copy as…" }));
        this.copyButton.root.dataset.name = "copy-as";
        this.saveButton = this.child(createKitIconButton(svgIcons.SaveAsIcon, () => this.saveButton && this.openMenu(this.saveButton.root, this.saveItems()), { title: "Save as…" }));
        this.saveButton.root.dataset.name = "save-as";
        toolbar.append(jsonTools, spacer, this.count, this.search.mount(), this.csvButton.mount(), this.copyButton.mount(), this.saveButton.mount());
        this.root.className = "grid-editor-view";
        this.root.replaceChildren(toolbar, error, filterSlot, host);

        this.model = new GridEditorModel(
            (message) => window.vscode.postMessage(message),
            (snapshot) => this.applySnapshot(snapshot),
            { initialDocument: window.initialDocument, appInput: window.appInput },
        );
        const initial = this.model.snapshot;
        this.grid = AVGrid.create<Row>(host, {
            name: "grid-editor", rows: initial.rows, columns: this.mapColumns(initial.columns, initial.rows),
            getRowKey: this.model.getRowKey, newRow: this.model.newRow,
            editable: initial.writable, canAddRows: initial.writable, canDeleteRows: initial.writable,
            onEdit: () => this.model?.markDirty() ?? false,
            onAddRows: (event) => {
                if (!this.model?.snapshot.writable) return false;
                event.rows.forEach((row) => this.model?.getRowKey(row));
                return this.model.markDirty();
            },
            onDeleteRows: () => this.model?.markDirty() ?? false,
            onVisibleRowsChange: (rows) => this.updateCount(rows.length),
        });
        this.model.attachGrid({
            getRows: () => this.grid!.getRows(), getColumns: () => this.grid!.getColumns(),
            setRows: (rows) => this.grid!.setRows(rows),
            setColumns: (columns) => this.grid!.setColumns(this.mapColumns(columns, this.grid!.getRows())),
            clearFilters: () => this.grid!.clearFilters(), setSort: (sort) => this.grid!.setSort(sort),
            clearFocus: () => this.grid!.clearFocus(), setOptions: (options) => this.grid!.setOptions(options),
        } satisfies GridEditorPort);
        this.filterBar = AVGrid.createFilterBar(filterSlot, { grid: this.grid });
        this.applySnapshot(initial);
        const onMessage = (event: MessageEvent<unknown>) => {
            const message = event.data as { command?: string; data?: { content?: unknown } };
            if (message && isGridEditorChangedCommand(message as any) && typeof message.data?.content === "string" && message.data.content !== this.model?.content) {
                this.columnsPopover?.outsideChanged();
                this.model?.receiveContent(message.data.content);
            }
        };
        window.addEventListener("message", onMessage);
        this.own(() => window.removeEventListener("message", onMessage));
        this.listen(this.root, "keydown", (event) => {
            if (event.ctrlKey && event.key.toLowerCase() === "f") { event.preventDefault(); this.search?.input.focus(); }
        });
        this.own(installGridClipboard(host, this.grid));
        this.own(() => { if (this.searchTimer !== undefined) window.clearTimeout(this.searchTimer); });
        this.own(() => this.closeCsvOptions());
        this.own(() => this.columnsPopover?.outsideChanged());
        this.own(() => this.filterBar?.destroy());
        this.own(() => this.grid?.destroy());
        this.own(() => this.model?.dispose());
    }

    protected onUpdate(): void {}

    private mapColumns(columns: GridDataColumn[], rows: readonly Row[]): Column<Row>[] {
        const withData = keysWithData(rows, columns.map((column) => column.key));
        return columns.map((column): Column<Row> => ({
            key: column.key, name: column.name, width: column.width, dataType: column.dataType,
            hidden: column.hidden, readonly: column.readonly || column.containsStructuredValue,
            options: column.options, filterType: "options",
            ...(column.numericText ? { sortValue: (row: Row) => numericTextSortValue(row[column.key]) } : {}),
            ...(column.dataType === "number" ? {
                validate: (_column, _row, value) => {
                    const number = blankToUndefined(value);
                    return number === null ? undefined : number;
                },
            } : column.dataType === "boolean" ? {
                validate: (gridColumn, row, value) => value === undefined || value === null || value === "" ? undefined : defaultValidate(gridColumn, row, value),
            } : {}),
            // av-grid rejects a column whose key no row holds unless it is computed: a column added in Edit Columns, a
            // CSV header past the last value, or supplied column metadata. A plain formatValue marks it as computed.
            ...(column.containsStructuredValue || !withData.has(column.key) ? {
                formatValue: (_gridColumn, row) => {
                    const value = row[column.key];
                    return value !== null && typeof value === "object" ? JSON.stringify(value) ?? "" : String(value ?? "");
                },
            } : {}),
        }));
    }

    private applySnapshot(snapshot: GridEditorSnapshot): void {
        if (this.count) this.updateCount(this.grid?.getVisibleRows().length ?? snapshot.rows.length, snapshot.rows.length);
        if (this.alert) { this.alert.textContent = snapshot.error; this.alert.hidden = !snapshot.error; }
        this.csvButton?.root.toggleAttribute("hidden", !snapshot.isCsv);
        this.root.querySelector<HTMLElement>("[data-name='json-tools']")?.toggleAttribute("hidden", snapshot.isCsv);
        this.saveButton?.setDisabled(!snapshot.writable);
        this.columnsButton?.setDisabled(!snapshot.writable || snapshot.isCsv);
        this.grid?.setOptions({ editable: snapshot.writable, canAddRows: snapshot.writable, canDeleteRows: snapshot.writable });
    }

    private updateCount(visible: number, total = this.grid?.getRows().length ?? 0): void {
        if (this.count) this.count.textContent = visible === total ? `[${total} rows]` : `[${visible} of ${total} rows]`;
    }

    private openEditColumns(): void {
        if (this.columnsPopover) { this.columnsPopover.toggleFromAnchor(); return; }
        const anchor = this.columnsButton?.root;
        const model = this.model;
        const start = model?.beginColumnEdit();
        if (!anchor || !model || !start || !this.grid) return;
        const bounds = this.grid.element.getBoundingClientRect();
        const popover = new EditColumnsView(anchor, start.drafts, start.generation, {
            width: Math.max(240, Math.min(440, bounds.width)),
            height: Math.max(160, Math.min(300, bounds.height)),
        }, {
            apply: (drafts, generation) => model.applyColumns(drafts, generation),
            unchanged: (generation) => model.generationId === generation && model.snapshot.writable,
            closed: (view) => { if (this.columnsPopover === view) this.columnsPopover = undefined; },
        });
        this.columnsPopover = popover;
    }

    private onSearch(value: string): void {
        this.searchValue = value;
        this.clearSearch?.root.toggleAttribute("hidden", !value);
        this.grid?.setOptions({ highlightString: value });
        if (this.searchTimer !== undefined) window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => this.grid?.setSearchString(this.searchValue), 150);
    }

    private clearSearchValue(): void {
        if (this.searchTimer !== undefined) window.clearTimeout(this.searchTimer);
        this.searchTimer = undefined;
        this.searchValue = "";
        if (this.search) this.search.value = "";
        this.grid?.setOptions({ highlightString: "" });
        this.grid?.setSearchString("");
        this.clearSearch?.root.toggleAttribute("hidden", true);
    }

    private openMenu(anchor: Element, items: MenuItem[]): void { void showMenu({ anchor, items, placement: "bottom-end" }); }

    private copyItems(): MenuItem[] {
        return [
            { label: "Copy as JSON", onClick: () => { const rows = this.grid?.getVisibleRows() ?? []; void navigator.clipboard.writeText(JSON.stringify(rows, null, 4)); } },
            { label: "Copy as CSV", onClick: () => { const rows = this.grid?.getVisibleRows() ?? []; const columns = this.visibleColumns(); void navigator.clipboard.writeText(recordsToCsv(rows, columns.map((column) => String(column.key)), { delimiter: this.model?.snapshot.delimiter ?? "," })); } },
            { label: "Copy formatted", onClick: () => { void copyFormatted(this.grid?.getVisibleRows() ?? [], this.visibleColumns()); } },
        ];
    }

    private saveItems(): MenuItem[] {
        return [
            { label: "Save as JSON", onClick: () => this.model?.saveAs("json") },
            { label: "Save as CSV", onClick: () => this.model?.saveAs("csv") },
        ];
    }

    private visibleColumns(): Column<Row>[] { return this.grid?.getColumns().filter((column) => !column.hidden) ?? []; }

    private openCsvOptions(): void {
        if (this.csvPopover) { this.closeCsvOptions(); return; }
        const button = this.csvButton?.root;
        const snapshot = this.model?.snapshot;
        if (!button || !snapshot || !this.model) return;
        const popover = new PopoverView({ anchor: button, placement: "bottom-end" });
        const panel = h("div", { className: "grid-editor-csv-options" });
        const header = new Checkbox({ label: "First row is header", checked: snapshot.withColumns, onChange: (withColumns) => this.model?.setCsvOptions({ withColumns }) });
        const delimiterLabel = h("div", { className: "grid-editor-delimiter-label" }, "Delimiter");
        const radios = [",", ";", "\t"].map((delimiter) => new Radio({
            label: delimiter === "\t" ? "Tab" : delimiter, name: "grid-editor-delimiter", value: delimiter,
            checked: delimiter === snapshot.delimiter, onChange: (value) => this.model?.setCsvOptions({ delimiter: value }),
        }));
        const other = new TextField({ value: snapshot.delimiter, onChange: (value) => {
            if (value.length === 1 && value !== '"' && value !== "\r" && value !== "\n") this.model?.setCsvOptions({ delimiter: value });
        } });
        other.input.setAttribute("aria-label", "Other delimiter");
        const controls: View<any>[] = [header, ...radios, other];
        panel.append(header.mount(), delimiterLabel, ...radios.map((radio) => radio.mount()), h("label", { className: "grid-editor-other" }, "Other", other.mount()));
        popover.content.appendChild(panel);
        popover.mount();
        this.csvPopover = popover;
        this.csvPopoverControls = controls;
        void popover.show().then(() => {
            if (this.csvPopover === popover) this.closeCsvOptions();
            else popover.dispose();
        });
    }

    private closeCsvOptions(): void {
        const popover = this.csvPopover;
        if (!popover) return;
        this.csvPopover = undefined;
        popover.close();
        for (const control of this.csvPopoverControls.splice(0)) control.dispose();
        popover.dispose();
    }
}

/** The keys that at least one row holds as an own property; stops scanning once every key is found. */
function keysWithData(rows: readonly Row[], keys: readonly string[]): Set<string> {
    const found = new Set<string>();
    for (const row of rows) {
        for (const key of keys) if (!found.has(key) && Object.prototype.hasOwnProperty.call(row, key)) found.add(key);
        if (found.size === keys.length) break;
    }
    return found;
}

export function mountGridEditor(root: HTMLElement): void { new GridEditorView(root).mount(); }
