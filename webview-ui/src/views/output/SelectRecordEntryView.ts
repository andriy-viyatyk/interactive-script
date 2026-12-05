import { AVGrid, type Column } from "av-grid";
import type { UiText, ViewMessage } from "../../../../shared/ViewMessage";
import type { GridColumn } from "../../../../shared/commands/output-grid";
import { h } from "../../ui/dom";
import { createKitIconButton } from "../../ui/button";
import { svgIcons } from "../../ui/icons";
import { TextField } from "../../ui/text-field";
import { installGridClipboard } from "../../grid-clipboard";
import { DialogFrame } from "./DialogFrame";
import { createEntryHeader } from "./EntryFrame";
import type { EntryContext, EntryView } from "./entry-types";
import { copies, createScriptGridState, mapScriptColumns, rowKey, tagRenderedRows, type ScriptGridRow, type ScriptGridState } from "./ScriptGridModel";
import "./script-grids.css";

type Data = { title?: UiText | null; records?: unknown; columns?: GridColumn[] | null; buttons?: UiText[] | null; result?: ScriptGridRow[] | null; resultButton?: string | null; multiple?: boolean | null };

function sameRow(left: ScriptGridRow, right: ScriptGridRow): boolean {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    return [...keys].every((key) => JSON.stringify(left[key]) === JSON.stringify(right[key]));
}

export class SelectRecordEntryView implements EntryView {
    private entry: ViewMessage;
    private readonly state: ScriptGridState;
    private readonly frame: DialogFrame;
    private readonly gridHost = h("div", { className: "script-grid-host select-record-grid", "data-entry-grid": "", "data-grid-kind": "select-record" });
    private readonly searchField: TextField;
    private readonly clearSearch = createKitIconButton(svgIcons.CloseIcon, () => this.setSearch(""), { title: "Clear search", className: "clear-search" });
    private readonly searchIcon = createKitIconButton(svgIcons.SearchIcon, () => {}, { title: "Search", className: "search-icon", disabled: true });
    private grid?: AVGrid<ScriptGridRow>;
    private disposeClipboard?: () => void;
    private disposed = false;
    private selectGuard = false;
    private searchTimer?: number;
    private rowObserver?: MutationObserver;

    constructor(entry: ViewMessage, private readonly context: EntryContext) {
        this.entry = entry;
        const data = this.data();
        this.gridHost.setAttribute("aria-label", "Select records");
        this.state = createScriptGridState(context, data.records);
        if (Array.isArray(data.result)) {
            const matched = this.state.rows.filter((row) => data.result!.some((selected) => sameRow(selected, row)));
            this.state.selectedKeys = matched.map((row) => rowKey(this.state, row));
            this.state.hasSelection = true;
        }
        this.clearSearch.root.hidden = !this.state.search;
        this.searchIcon.root.setAttribute("aria-hidden", "true"); this.searchIcon.root.tabIndex = -1;
        this.searchField = new TextField({ value: this.state.search, placeholder: "Search", onInput: (value) => this.setSearch(value), endButtons: [this.clearSearch, this.searchIcon] });
        this.searchField.root.classList.add("search-field"); this.searchField.input.setAttribute("aria-label", "Search records");
        this.frame = new DialogFrame(context, entry, {
            active: !data.resultButton, buttons: data.buttons ?? undefined,
            defaults: ["!Select"], required: () => !this.state.hasSelection || !(this.state.selectedKeys?.length),
            requiredHint: "Select record to proceed.", onAnswer: (button) => this.answer(button),
        });
        const header = createEntryHeader(data.title ?? undefined, [this.searchField.mount()]);
        if (header) this.frame.root.insertBefore(header, this.frame.body);
        this.frame.body.hidden = true;
        this.frame.root.insertBefore(this.gridHost, this.frame.hint);
        this.frame.root.classList.add("script-grid-entry", "select-record-entry");
        this.gridHost.dataset.gridMultiple = String(data.multiple ?? false);
        this.frame.root.addEventListener("keydown", (event) => {
            if (event.ctrlKey && event.key.toLowerCase() === "f") { event.preventDefault(); this.searchField.input.focus(); }
        });
    }

    mount(parent: HTMLElement): void { parent.append(this.frame.root); this.createGrid(); }

    update(entry: ViewMessage): void {
        this.entry = entry;
        const data = this.data();
        if (data.resultButton && Array.isArray(data.result)) {
            const matched = this.state.rows.filter((row) => data.result!.some((selected) => sameRow(selected, row)));
            this.state.selectedKeys = matched.map((row) => rowKey(this.state, row));
            this.state.hasSelection = true;
        }
        this.frame.update(entry, data.buttons ?? undefined, ["!Select"], () => !this.state.hasSelection || !(this.state.selectedKeys?.length), "Select record to proceed.", (button) => this.answer(button));
        this.frame.root.dataset.active = String(!data.resultButton);
        this.grid?.setOptions({ selectColumn: !data.resultButton && Boolean(data.multiple) });
        if (data.resultButton) this.grid?.setSelected(this.state.selectedKeys ?? []);
        this.context.rowHeightChanged();
    }

    dispose(): void {
        this.disposed = true; this.saveGridState(); this.disposeGrid();
        this.searchField.dispose(); this.clearSearch.dispose(); this.searchIcon.dispose(); this.frame.dispose();
    }

    private data(): Data { return (this.entry.data ?? {}) as Data; }
    private isAnswered(): boolean { return Boolean(this.data().resultButton); }
    private persist(): void { this.context.setState("grid", this.state); }

    private createGrid(): void {
        const data = this.data(); const multiple = Boolean(data.multiple);
        const columns: Column<ScriptGridRow>[] = mapScriptColumns(this.state.rows, data.columns ?? undefined);
        this.grid = AVGrid.create<ScriptGridRow>(this.gridHost, {
            name: "script-select-record-grid", rows: this.state.rows, columns,
            getRowKey: (row) => rowKey(this.state, row), focus: this.state.focus,
            selected: this.state.selectedKeys ?? [], selectColumn: multiple && !this.isAnswered(),
            filters: this.state.filters, sort: this.state.sort,
            initialScroll: { top: this.state.scrollTop, left: this.state.scrollLeft },
            searchString: this.state.search, disableFiltering: false,
            growToWidth: "100%", growToHeight: "400px", whiteSpaceY: 0,
            editable: false,
            onSelectionChange: (keys) => this.onSelection(keys),
            onCellClick: (cell) => { if (!multiple) this.onSelection([cell.rowKey]); },
            onFocusChange: (focus) => { if (!this.disposed) { this.state.focus = focus; this.persist(); } },
            onFiltersChange: (filters) => { if (!this.disposed) { this.state.filters = filters; this.persist(); } },
            onSortChange: (sort) => { if (!this.disposed) { this.state.sort = sort; this.persist(); } },
            onScrollChange: (scroll) => { if (!this.disposed) { this.state.scrollTop = scroll.scrollTop; this.state.scrollLeft = scroll.scrollLeft; this.persist(); } },
        });
        this.grid.element.querySelector<HTMLElement>(".avg-viewport")?.setAttribute("data-grid-scroll", "");
        this.rowObserver = tagRenderedRows(this.grid, this.gridHost, this.state);
        this.disposeClipboard = installGridClipboard(this.gridHost, this.grid);
        this.restoreScroll(); this.persist();
    }

    private onSelection(keys: string[]): void {
        if (this.disposed || this.isAnswered()) { this.restoreSelection(); return; }
        if (this.selectGuard) return;
        this.selectGuard = true;
        this.state.selectedKeys = [...keys]; this.state.hasSelection = true;
        this.grid?.setSelected(keys);
        const selected = this.state.rows.filter((row) => keys.includes(rowKey(this.state, row)));
        const next = { ...this.entry, data: { ...this.data(), result: copies(selected) } } as ViewMessage;
        this.context.updateEntry(next);
        this.persist(); this.frame.refreshRequired(trueIfEmpty(selected), "Select record to proceed.");
        this.selectGuard = false;
    }

    private restoreSelection(): void { this.grid?.setSelected(this.state.selectedKeys ?? []); }

    private setSearch(value: string): void {
        this.state.search = value; this.searchField.value = value; this.clearSearch.root.hidden = !value;
        this.persist();
        if (!this.grid) return;
        if (value && this.state.frozenHeight === undefined) this.state.frozenHeight = this.gridHost.clientHeight;
        if (!value) this.state.frozenHeight = undefined;
        this.gridHost.style.height = this.state.frozenHeight === undefined ? "" : `${this.state.frozenHeight}px`;
        if (this.searchTimer !== undefined) window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => {
            if (!this.disposed) this.grid?.setOptions({ searchString: value });
            this.context.rowHeightChanged();
        }, 120);
    }

    private answer(button: string): ViewMessage | undefined {
        if (this.isAnswered()) return undefined;
        const selected = this.state.hasSelection ? this.state.rows.filter((row) => (this.state.selectedKeys ?? []).includes(rowKey(this.state, row))) : undefined;
        const reply = { ...this.entry, data: { ...this.data(), resultButton: button, result: copies(selected) } } as ViewMessage;
        this.grid?.setOptions({ selectColumn: false });
        return reply;
    }

    private saveGridState(): void {
        if (!this.grid) return;
        this.state.focus = this.grid.getFocus(); this.state.filters = this.grid.getFilters(); this.state.sort = this.grid.getSort();
        const scroller = this.grid.element.querySelector<HTMLElement>(".avg-viewport");
        if (scroller) { this.state.scrollTop = scroller.scrollTop; this.state.scrollLeft = scroller.scrollLeft; }
        this.persist();
    }

    private restoreScroll(): void {
        requestAnimationFrame(() => {
            const scroller = this.grid?.element.querySelector<HTMLElement>(".avg-viewport");
            if (scroller && !this.disposed) { scroller.scrollTop = this.state.scrollTop; scroller.scrollLeft = this.state.scrollLeft; }
        });
    }

    private disposeGrid(): void {
        if (this.searchTimer !== undefined) window.clearTimeout(this.searchTimer);
        this.disposeClipboard?.(); this.disposeClipboard = undefined; this.rowObserver?.disconnect(); this.rowObserver = undefined; this.grid?.destroy(); this.grid = undefined;
    }
}

function trueIfEmpty(rows: readonly ScriptGridRow[]): boolean { return rows.length === 0; }
