import { AVGrid, type Column } from "av-grid";
import type { UiText, ViewMessage } from "../../../../shared/ViewMessage";
import type { GridColumn } from "../../../../shared/commands/output-grid";
import { h } from "../../ui/dom";
import { installGridClipboard } from "../../grid-clipboard";
import { DialogFrame } from "./DialogFrame";
import type { EntryContext, EntryView } from "./entry-types";
import { copies, createScriptGridState, mapScriptColumns, rowKey, tagRenderedRows, type ScriptGridRow, type ScriptGridState } from "./ScriptGridModel";
import "./script-grids.css";

type Data = { title?: UiText | null; columns?: GridColumn[] | null; buttons?: UiText[] | null; result?: unknown; resultButton?: string | null; editOnly?: boolean };

export class GridInputEntryView implements EntryView {
    private entry: ViewMessage;
    private readonly state: ScriptGridState;
    private readonly frame: DialogFrame;
    private readonly gridHost = h("div", { className: "script-grid-host", "data-entry-grid": "", "data-grid-kind": "input", "data-grid-multiple": "false" });
    private grid?: AVGrid<ScriptGridRow>;
    private disposeClipboard?: () => void;
    private disposed = false;
    private syncTimer?: number;
    private rowObserver?: MutationObserver;

    constructor(entry: ViewMessage, private readonly context: EntryContext) {
        this.entry = entry;
        this.gridHost.setAttribute("aria-label", "Editable input grid");
        const data = this.data();
        this.state = createScriptGridState(context, data.result);
        this.frame = new DialogFrame(context, entry, {
            title: data.title ?? undefined, active: !data.resultButton, buttons: data.buttons ?? undefined,
            defaults: ["Proceed"], required: () => false,
            onAnswer: (button) => this.answer(button),
        });
        this.frame.root.classList.add("script-grid-entry");
    }

    mount(parent: HTMLElement): void {
        parent.append(this.frame.root);
        this.frame.body.hidden = true;
        this.frame.root.insertBefore(this.gridHost, this.frame.hint);
        this.createGrid();
    }

    update(entry: ViewMessage): void {
        this.entry = entry;
        const data = this.data();
        this.frame.update(entry, data.buttons ?? undefined, ["Proceed"], () => false, undefined, (button) => this.answer(button));
        this.frame.root.dataset.active = String(!data.resultButton);
        this.grid?.setOptions({ editable: !data.resultButton, canAddRows: !data.resultButton && !data.editOnly, canDeleteRows: !data.resultButton && !data.editOnly });
        this.context.rowHeightChanged();
    }

    dispose(): void { this.disposed = true; this.saveGridState(); this.disposeGrid(); this.frame.dispose(); }

    private data(): Data { return (this.entry.data ?? {}) as Data; }
    private isAnswered(): boolean { return Boolean(this.data().resultButton); }
    private persist(): void { this.context.setState("grid", this.state); }

    private createGrid(): void {
        const data = this.data();
        const columns: Column<ScriptGridRow>[] = mapScriptColumns(this.state.rows, data.columns ?? undefined);
        this.grid = AVGrid.create<ScriptGridRow>(this.gridHost, {
            name: "script-input-grid", rows: this.state.rows, columns,
            getRowKey: (row) => rowKey(this.state, row), focus: this.state.focus,
            filters: this.state.filters, sort: this.state.sort,
            initialScroll: { top: this.state.scrollTop, left: this.state.scrollLeft },
            growToWidth: "100%", disableFiltering: true, growToHeight: "300px",
            editable: !this.isAnswered(), canAddRows: !this.isAnswered() && !data.editOnly,
            canDeleteRows: !this.isAnswered() && !data.editOnly,
            onFocusChange: (focus) => { if (!this.disposed) { this.state.focus = focus; this.persist(); } },
            onFiltersChange: (filters) => { if (!this.disposed) { this.state.filters = filters; this.persist(); } },
            onSortChange: (sort) => { if (!this.disposed) { this.state.sort = sort; this.persist(); } },
            onScrollChange: (scroll) => { if (!this.disposed) { this.state.scrollTop = scroll.scrollTop; this.state.scrollLeft = scroll.scrollLeft; this.persist(); } },
            onEdit: () => !this.disposed && !this.isAnswered(),
            onAddRows: (event) => {
                if (this.disposed || this.isAnswered() || this.data().editOnly) return false;
                event.rows.forEach((row) => rowKey(this.state, row));
                this.queueRowsSync(); return true;
            },
            onDeleteRows: () => { if (this.disposed || this.isAnswered() || this.data().editOnly) return false; this.queueRowsSync(); return true; },
        });
        this.grid.element.querySelector<HTMLElement>(".avg-viewport")?.setAttribute("data-grid-scroll", "");
        this.rowObserver = tagRenderedRows(this.grid, this.gridHost, this.state);
        this.disposeClipboard = installGridClipboard(this.gridHost, this.grid);
        this.restoreScroll();
        this.persist();
    }

    private queueRowsSync(): void {
        if (this.syncTimer !== undefined) window.clearTimeout(this.syncTimer);
        this.syncTimer = window.setTimeout(() => {
            this.syncTimer = undefined;
            if (!this.grid || this.disposed) return;
            this.state.rows = this.grid.getRows().slice();
            this.persist();
        }, 0);
    }

    private saveGridState(): void {
        if (!this.grid) return;
        this.state.rows = this.grid.getRows().slice();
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

    private answer(button: string): ViewMessage | undefined {
        if (this.isAnswered()) return undefined;
        this.grid?.setOptions({ editable: false, canAddRows: false, canDeleteRows: false });
        this.state.rows = this.grid?.getRows().slice() ?? this.state.rows;
        const reply = { ...this.entry, data: { ...this.data(), resultButton: button, result: copies(this.state.rows) } } as ViewMessage;
        return reply;
    }

    private disposeGrid(): void {
        if (this.syncTimer !== undefined) window.clearTimeout(this.syncTimer);
        this.disposeClipboard?.(); this.disposeClipboard = undefined;
        this.rowObserver?.disconnect(); this.rowObserver = undefined;
        this.grid?.destroy(); this.grid = undefined;
    }
}
