import { AVGrid, Popover } from "av-grid";
import type { Column } from "av-grid";
import { createKitButton } from "../../ui/button";
import { h } from "../../ui/dom";
import { PopoverView } from "../../ui/popover";
import type { EditColumnDraft } from "./EditColumnsModel";
import { installGridClipboard } from "../../grid-clipboard";

interface EditColumnsActions {
    apply(drafts: readonly EditColumnDraft[], generation: number): { ok: boolean; error?: string };
    unchanged(generation: number): boolean;
    closed(view: EditColumnsView): void;
}

let nextDraftId = 0;

export class EditColumnsView {
    private readonly popover: PopoverView;
    private readonly grid: AVGrid<EditColumnDraft>;
    private readonly error: HTMLElement;
    private readonly applyButton: ReturnType<typeof createKitButton>;
    private readonly cancelButton: ReturnType<typeof createKitButton>;
    private readonly roots = new Set<HTMLElement>();
    private readonly unsubscribePopovers: () => void;
    private dirty = false;
    private applying = false;
    private closedFlag = false;

    constructor(
        anchor: HTMLElement,
        readonly drafts: EditColumnDraft[],
        private readonly generation: number,
        gridSize: { width: number; height: number },
        private readonly actions: EditColumnsActions,
    ) {
        this.popover = new PopoverView({
            anchor, placement: "bottom-end", offset: [0, 2], resizable: true,
            size: gridSize, minWidth: 240, minHeight: 160,
            closeOnEscape: false, closeOnOutside: false,
            onOutside: (event) => this.onOutside(event),
        });
        const panel = h("div", { className: "grid-editor-columns-panel" });
        const host = h("div", { className: "grid-editor-columns-grid" });
        this.error = h("div", { className: "grid-editor-columns-error", role: "alert", hidden: true });
        const footer = h("div", { className: "grid-editor-columns-actions" });
        this.cancelButton = createKitButton("Cancel", () => this.close(true));
        this.applyButton = createKitButton("Apply", () => this.apply(), { primary: true });
        footer.append(this.error, this.cancelButton.mount(), this.applyButton.mount());
        panel.append(host, footer);
        this.popover.content.appendChild(panel);

        const columns: Column<EditColumnDraft>[] = [
            { key: "visible", name: "Visible", dataType: "boolean", width: 76 },
            { key: "newDataType", name: "Type", dataType: "string", options: ["string", "number", "boolean"], width: 100,
                cellClass: (cell) => cell.row.structured ? "grid-editor-column-locked" : undefined },
            { key: "newKey", name: "Key*", dataType: "string", width: 150 },
            { key: "newName", name: "Caption", dataType: "string", width: 150 },
        ];
        this.grid = AVGrid.create(host, {
            name: "edit-columns-grid", rows: drafts, columns, getRowKey: (row) => row.id,
            editable: true, canAddRows: true, canDeleteRows: true,
            rowNoun: "column", disableSorting: true, disableFiltering: true,
            newRow: () => ({ id: `new-column-${nextDraftId++}`, width: 100, structured: false, visible: true, newKey: "", newDataType: "string", newName: "" }),
            onEdit: (event) => {
                if (event.columnKey === "newDataType") {
                    if (!["string", "number", "boolean"].includes(event.value)) return false;
                    if (event.row.structured && event.value !== event.row.oldDataType) return false;
                }
                if (event.columnKey === "newKey" && (event.row.newName === "" || event.row.newName === event.previousValue)) {
                    event.row.newName = String(event.value ?? "");
                }
                this.changed();
                queueMicrotask(() => { if (!this.closedFlag) this.grid.refresh(); });
                return true;
            },
            onAddRows: (event) => { event.rows.forEach((row) => { row.structured = false; row.visible = true; }); this.changed(); return true; },
            onDeleteRows: () => { this.changed(); return true; },
        });
        this.popover.mount();
        this.unsubscribePopovers = Popover.onOpenChange((root, open) => {
            if (open && (this.grid.element.contains(document.activeElement) || this.popover.root.contains(document.activeElement))) this.roots.add(root);
            else if (!open) this.roots.delete(root);
        });
        document.addEventListener("keydown", this.onEscape);
        this.popover.content.addEventListener("focusin", this.updateActionState);
        this.popover.content.addEventListener("input", this.updateActionState);
        this.disposeClipboard = installGridClipboard(this.popover.content, this.grid);
        void this.popover.show().then(() => this.finishClose());
    }

    private readonly disposeClipboard: () => void;

    toggleFromAnchor(): void {
        if (!this.dirty && this.actions.unchanged(this.generation)) this.close(false);
    }

    outsideChanged(): void { this.close(false, true); }

    private readonly onEscape = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        queueMicrotask(() => {
            if (event.defaultPrevented || this.closedFlag || this.isTrackedPopover(event.target)) return;
            if (!this.dirty && this.actions.unchanged(this.generation)) this.close(false);
        });
    };

    private readonly updateActionState = () => {
        this.applyButton.setDisabled(!this.actions.unchanged(this.generation));
    };

    private isTrackedPopover(target: EventTarget | null): boolean {
        return target instanceof Node && [...this.roots].some((root) => root === target || root.contains(target));
    }

    private onOutside(event: Event): void {
        if (this.isTrackedPopover(event.target)) return;
        this.grid.commitEdit();
        if (!this.dirty && this.actions.unchanged(this.generation)) this.close(false);
    }

    private changed(): void {
        this.dirty = true;
        this.error.textContent = "";
        this.error.hidden = true;
        this.applyButton.setDisabled(false);
    }

    private apply(): void {
        if (!this.actions.unchanged(this.generation)) return;
        this.grid.commitEdit();
        const result = this.actions.apply(this.grid.getRows(), this.generation);
        if (!result.ok) {
            this.error.textContent = result.error ?? "Columns could not be applied";
            this.error.hidden = false;
            return;
        }
        this.applying = true;
        this.close(false);
    }

    private close(discard: boolean, force = false): void {
        if (this.closedFlag) return;
        if (!force && !discard && !this.applying && this.dirty && this.actions.unchanged(this.generation)) return;
        this.closedFlag = true;
        this.grid.destroy();
        this.cancelButton.dispose();
        this.applyButton.dispose();
        this.disposeClipboard();
        document.removeEventListener("keydown", this.onEscape);
        this.popover.content.removeEventListener("focusin", this.updateActionState);
        this.popover.content.removeEventListener("input", this.updateActionState);
        this.unsubscribePopovers();
        this.roots.clear();
        this.actions.closed(this);
        this.popover.dispose();
    }

    private finishClose(): void {
        if (this.closedFlag) return;
        this.closedFlag = true;
        this.grid.destroy();
        this.cancelButton.dispose(); this.applyButton.dispose(); this.disposeClipboard();
        document.removeEventListener("keydown", this.onEscape);
        this.popover.content.removeEventListener("focusin", this.updateActionState);
        this.popover.content.removeEventListener("input", this.updateActionState);
        this.unsubscribePopovers(); this.roots.clear();
        this.actions.closed(this);
        this.popover.dispose();
    }
}
