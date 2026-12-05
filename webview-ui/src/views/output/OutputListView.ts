import { MeasuredRowGrid, type MeasuredRowCellParams } from "av-grid";
import type { ViewMessage } from "../../../../shared/ViewMessage";
import { OutputModel, type OutputChange } from "./OutputModel";
import { EntryHost } from "./EntryHost";
import type { EntryContext } from "./entry-types";

const FOLLOW_WINDOW_MS = 1000;

type Cell = HTMLElement & { __entryHost?: EntryHost; __entryId?: string; __inner?: HTMLElement };

export class OutputListView {
    private grid?: MeasuredRowGrid;
    private readonly cells = new Set<Cell>();
    private readonly contextFor: (message: ViewMessage) => EntryContext;
    private pendingFrame?: number;
    private pendingScrollFrame?: number;
    private readonly measurementObserver = new ResizeObserver(() => this.keepFollowing());
    private readonly replacements = new Set<number>();
    private appended = false;
    /** Until this time (performance.now()), keep the list scrolled to its end while late row measurements land. */
    private followUntil = 0;
    private followFrame?: number;
    private disposed = false;
    private readonly unsubscribe: () => void;
    private list: HTMLElement;

    constructor(private readonly host: HTMLElement, private readonly model: OutputModel, contextFor: (message: ViewMessage) => EntryContext) {
        this.contextFor = contextFor;
        this.list = document.createElement("div");
        this.list.className = "output-list-wrap";
        this.host.appendChild(this.list);
        this.createGrid();
        this.unsubscribe = model.subscribe((change) => this.onChange(change));
    }

    measureEntry(message: ViewMessage): void { this.requestMeasure(message); }

    dispose(): void {
        this.disposed = true;
        this.cancelFrames();
        this.unsubscribe();
        this.measurementObserver.disconnect();
        this.grid?.destroy();
        this.grid = undefined;
        for (const cell of this.cells) this.release(cell);
        this.cells.clear();
        this.host.replaceChildren();
    }

    private createGrid(): void {
        this.grid = new MeasuredRowGrid(this.list, {
            rowCount: () => this.model.entries.length,
            columnCount: 1,
            columnWidth: () => "100%",
            fitToWidth: true,
            height: "100%",
            minRowHeight: 18,
            preferMinHeightForNewRows: true,
            onCellReleased: (element) => this.release(element as Cell),
            renderCell: (params) => this.renderCell(params),
        });
        this.list = this.grid.scrollElement;
        this.list.dataset.outputList = "";
    }

    private renderCell(params: MeasuredRowCellParams): HTMLElement {
        const message = this.model.entries[params.row];
        if (!message) return params.previous ?? params.recycle?.() ?? document.createElement("div");
        const cell = (params.previous ?? params.recycle?.() ?? document.createElement("div")) as Cell;
        this.cells.add(cell);
        for (const [property, value] of Object.entries(params.style)) {
            const cssValue = typeof value === "number" ? `${value}px` : value;
            cell.style.setProperty(property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`), cssValue);
        }
        let entryHost = cell.__entryHost;
        if (cell.__entryId !== message.commandId || !entryHost) {
            this.releaseHost(cell);
            cell.replaceChildren();
            const inner = document.createElement("div");
            inner.className = "output-measured-content";
            entryHost = new EntryHost(message, this.contextFor(message));
            inner.appendChild(entryHost.root);
            cell.appendChild(inner);
            cell.__entryHost = entryHost;
            cell.__entryId = message.commandId;
            cell.__inner = inner;
            this.measurementObserver.observe(inner);
        } else {
            entryHost.update(message, this.contextFor(message));
        }
        params.measure(cell.__inner!);
        return cell;
    }

    private onChange(change: OutputChange): void {
        if (this.disposed) return;
        if (change.type === "clear") {
            this.cancelFrames();
            this.replacements.clear();
            this.appended = false;
            this.followUntil = 0;
            this.grid?.destroy();
            for (const cell of [...this.cells]) this.release(cell);
            this.cells.clear();
            this.host.replaceChildren();
            // Only the grid's scroll element carries data-output-list (the tooling contract); the wrapper is plain.
            this.list = document.createElement("div");
            this.list.className = "output-list-wrap";
            this.host.appendChild(this.list);
            this.createGrid();
            return;
        }
        if (change.type === "append") {
            this.appended = true;
            this.followUntil = performance.now() + FOLLOW_WINDOW_MS;
        }
        if (change.type === "replace") this.replacements.add(change.index);
        if (change.type === "append" || change.type === "replace") this.scheduleBatch();
    }

    private scheduleBatch(): void {
        if (this.pendingFrame !== undefined || this.disposed) return;
        this.pendingFrame = requestAnimationFrame(() => {
            this.pendingFrame = undefined;
            if (this.disposed || !this.grid) return;
            const updates = [...this.replacements];
            this.replacements.clear();
            const didAppend = this.appended;
            this.appended = false;
            const last = this.model.entries.length - 1;
            this.grid.model.update({ all: didAppend, rows: updates });
            if (didAppend && last >= 0) {
                this.grid.model.scrollToRow(last, "bottom");
                this.keepFollowing();
            }
        });
    }

    private requestMeasure(message: ViewMessage): void {
        const cell = [...this.cells].find((candidate) => candidate.__entryId === message.commandId);
        if (!cell || this.disposed) return;
        if (this.pendingScrollFrame !== undefined) cancelAnimationFrame(this.pendingScrollFrame);
        this.pendingScrollFrame = requestAnimationFrame(() => {
            this.pendingScrollFrame = undefined;
            if (this.disposed || !this.grid || !cell.__inner?.isConnected) return;
            const index = this.model.entries.findIndex((entry) => entry.commandId === message.commandId);
            if (index < 0 || cell.__entryId !== message.commandId) return;
            this.grid.model.update({ rows: [index] });
        });
    }

    private release(element: Cell): void {
        this.cells.delete(element);
        if (element.__inner) this.measurementObserver.unobserve(element.__inner);
        this.releaseHost(element);
        element.__entryId = undefined;
        element.__inner = undefined;
    }

    /**
     * Each append scrolls to the end, and for FOLLOW_WINDOW_MS afterwards every frame puts the
     * list back at the end, because measured row heights arrive later (debounced) and grow the content below the view.
     */
    private keepFollowing(): void {
        if (this.followFrame !== undefined || this.disposed) return;
        const step = () => {
            this.followFrame = undefined;
            if (this.disposed || !this.grid || performance.now() > this.followUntil) return;
            const scroller = this.grid.scrollElement;
            if (scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1) {
                const last = this.model.entries.length - 1;
                if (last >= 0) this.grid.model.scrollToRow(last, "bottom");
            }
            this.followFrame = requestAnimationFrame(step);
        };
        this.followFrame = requestAnimationFrame(step);
    }

    private releaseHost(cell: Cell): void {
        cell.__entryHost?.dispose();
        cell.__entryHost = undefined;
    }

    private cancelFrames(): void {
        if (this.pendingFrame !== undefined) cancelAnimationFrame(this.pendingFrame);
        if (this.pendingScrollFrame !== undefined) cancelAnimationFrame(this.pendingScrollFrame);
        if (this.followFrame !== undefined) cancelAnimationFrame(this.followFrame);
        this.followFrame = undefined;
        this.pendingFrame = undefined;
        this.pendingScrollFrame = undefined;
    }
}
