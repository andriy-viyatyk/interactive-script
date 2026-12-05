import { AVGrid, type CellFocus, type Column } from "av-grid";
import commands from "../../../../shared/commands";
import type { ViewMessage } from "../../../../shared/ViewMessage";
import type { WindowGridData } from "../../../../shared/commands/window";
import { getScriptGridData, getRowKey } from "../../grid-columns";
import { installGridClipboard } from "../../grid-clipboard";
import { createKitIconButton } from "../../ui/button";
import { svgIcons } from "../../ui/icons";
import { h } from "../../ui/dom";
import { TextField } from "../../ui/text-field";
import { renderUiText } from "../../ui/ui-text";
import type { EntryContext, EntryView } from "./entry-types";
import { createEntryFrame, createEntryHeader } from "./EntryFrame";

type Row = Record<string, unknown>;
interface OutputGridEntryData {
    data?: unknown;
    title?: Parameters<typeof renderUiText>[0];
    columns?: Array<{ key: string; title?: string; width?: number; dataType?: "string" | "number" | "boolean"; options?: string[]; hidden?: boolean; readonly?: boolean }>;
}

export class GridEntryView implements EntryView {
    private readonly root = createEntryFrame();
    private readonly gridHost = h("div", { className: "output-grid-host" });
    private readonly clearSearch = createKitIconButton(svgIcons.CloseIcon, () => this.setSearch(""), { title: "Clear search", className: "clear-search" });
    private readonly searchIcon = createKitIconButton(svgIcons.SearchIcon, () => {}, { title: "Search", className: "search-icon", disabled: true });
    private readonly searchField: TextField;
    private readonly openButton = createKitIconButton(svgIcons.OpenWindowIcon, () => this.openWindow(), { title: "Open in separate window" });
    private readonly header: HTMLDivElement;
    private entry: ViewMessage;
    private grid?: AVGrid<Row>;
    private disposeClipboard?: () => void;
    private scrollTop = 0;
    private focus?: CellFocus<Row>;

    constructor(entry: ViewMessage, private readonly context: EntryContext) {
        this.entry = entry;
        const search = context.getState("search", "");
        this.clearSearch.root.hidden = !search;
        this.searchIcon.root.setAttribute("aria-hidden", "true");
        this.searchIcon.root.tabIndex = -1;
        this.searchField = new TextField({ value: search, placeholder: "Search", onInput: (value) => this.setSearch(value), endButtons: [this.clearSearch, this.searchIcon] });
        this.searchField.root.classList.add("search-field");
        this.searchField.input.setAttribute("aria-label", "Search grid");
        this.scrollTop = context.getState("scrollTop", 0);
        this.focus = context.getState<CellFocus<Row> | undefined>("focus", undefined);
        this.header = createEntryHeader(this.data().title, [this.searchField.mount(), this.openButton.mount()])!;
        this.root.classList.add("output-grid-entry");
        this.root.tabIndex = 0;
        this.root.append(this.header, this.gridHost);
        this.root.addEventListener("keydown", (event) => {
            if (event.ctrlKey && event.key.toLowerCase() === "f") { event.preventDefault(); this.searchField.input.focus(); }
        });
    }

    mount(parent: HTMLElement): void { parent.append(this.root); this.update(this.entry); }
    update(entry: ViewMessage): void {
        this.entry = entry;
        const data = this.data();
        const source = getScriptGridData(data.data, data.columns);
        const columns: Column<Row>[] = source.columns.map((column) => ({
            key: column.key, name: column.name, width: column.width, dataType: column.dataType,
            hidden: column.hidden, readonly: column.readonly || column.containsStructuredValue,
            options: column.options, filterType: "options", resizable: true,
            formatValue: (_gridColumn, row) => {
                const value = row[column.key];
                return value !== null && typeof value === "object" ? JSON.stringify(value) ?? "" : String(value ?? "");
            },
        }));
        this.header.firstElementChild?.replaceWith(renderUiText(data.title));
        if (this.grid) {
            this.grid.setRows(source.rows);
            this.grid.setColumns(columns);
            this.grid.setOptions({ highlightString: this.searchField.value });
            this.grid.setSearchString(this.searchField.value);
            return;
        }
        // The grid grows with its rows to 400 px, then scrolls internally.
        this.grid = AVGrid.create<Row>(this.gridHost, {
            name: "script-output-grid", rows: source.rows, columns, getRowKey,
            growToWidth: "100%", growToHeight: "400px", whiteSpaceY: 0,
            searchString: this.searchField.value,
            focus: this.focus,
            onFocusChange: (focus) => { this.focus = focus; this.context.setState("focus", focus); },
        });
        this.disposeClipboard = installGridClipboard(this.gridHost, this.grid);
        const scroller = this.grid.element.querySelector<HTMLElement>(".avg-viewport");
        if (scroller) scroller.scrollTop = this.scrollTop;
    }

    dispose(): void {
        const scroller = this.grid?.element.querySelector<HTMLElement>(".avg-viewport");
        if (scroller) this.scrollTop = scroller.scrollTop;
        this.focus = this.grid?.getFocus();
        this.context.setState("focus", this.focus);
        this.context.setState("scrollTop", this.scrollTop);
        this.disposeGrid();
        this.searchField.dispose();
        this.openButton.dispose();
        this.root.remove();
    }

    private data(): OutputGridEntryData { return (this.entry.data ?? {}) as OutputGridEntryData; }

    private setSearch(value: string): void {
        this.searchField.value = value;
        this.clearSearch.root.hidden = !value;
        this.context.setState("search", value);
        this.grid?.setOptions({ highlightString: value });
        this.grid?.setSearchString(value);
    }

    private openWindow(): void {
        const data = this.data();
        this.context.sendReply(commands.window.showGrid({ data: data.data as WindowGridData["data"] ?? [], title: data.title, columns: data.columns }));
    }

    private disposeGrid(): void {
        this.disposeClipboard?.();
        this.disposeClipboard = undefined;
        this.grid?.destroy();
        this.grid = undefined;
        this.gridHost.replaceChildren();
    }
}
