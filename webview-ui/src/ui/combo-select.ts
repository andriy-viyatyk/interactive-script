import { Popover, VirtualList, injectStyles } from "av-grid";
import type { VirtualListItem, VirtualListValue } from "av-grid";
import { h } from "./dom";
import { View } from "./view";

export interface ComboSelectOptions {
    items: VirtualListItem[]; value?: VirtualListValue; disabled?: boolean; placeholder?: string;
    onChange?: (value: VirtualListValue, item: VirtualListItem) => void;
}

export class ComboSelect extends View<ComboSelectOptions> {
    readonly input: HTMLInputElement;
    private popover?: Popover;
    private list?: VirtualList;
    private generation = 0;
    private restoringFocus = false;

    constructor(options: ComboSelectOptions) {
        const input = h("input", { className: "kit-combo-select", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false" });
        input.dataset.type = "combo-select";
        super(input, options); this.input = input;
        // The list is built with `onSearch`, so it does not filter itself, and `setSearch` never calls
        // `onSearch` (only its own search box does): narrow the items here.
        this.listen(input, "input", () => { this.open(); this.filter(input.value); });
        this.listen(input, "keydown", (event) => this.onKeyDown(event));
        this.listen(input, "focus", () => { if (!this.input.disabled && !this.restoringFocus) this.open(); });
    }

    protected onUpdate(options: ComboSelectOptions): void {
        const selected = options.items.find((item) => item.value === options.value);
        if (document.activeElement !== this.input) this.input.value = selected?.label ?? (options.value === undefined ? "" : String(options.value));
        this.input.disabled = options.disabled ?? false;
        this.input.dataset.disabled = String(this.input.disabled);
        this.input.placeholder = options.placeholder ?? "";
        if (this.input.disabled) this.close();
        if (this.list) {
            this.list.setItems([...options.items]);
            this.list.setSelected(options.value === undefined ? [] : [options.value]);
            this.filter(this.input.value);
        }
    }

    get value(): VirtualListValue | undefined { return this.props.value; }
    setDisabled(disabled: boolean): void {
        this.input.disabled = disabled;
        this.input.dataset.disabled = String(disabled);
        if (disabled) this.close();
    }

    private open(): void {
        if (this.popover || this.input.disabled) return;
        injectStyles();
        const generation = ++this.generation;
        const list = new VirtualList({
            items: [...this.props.items], selected: this.props.value === undefined ? [] : [this.props.value],
            multiple: false, search: false, onSearch: (text) => this.filter(text),
            onActivate: (item) => this.select(item, generation),
        });
        const popover = new Popover({ anchor: this.input, matchAnchorWidth: true, autoFocus: false, closeOnEscape: false, closeOnOutside: true });
        popover.root.classList.add("kit-popover");
        popover.content.classList.add("kit-popover-content");
        popover.root.dataset.type = "popover";
        popover.content.append(list.element);
        this.list = list; this.popover = popover;
        this.input.setAttribute("aria-expanded", "true");
        this.input.setAttribute("aria-controls", list.listId ?? "");
        this.filter(this.input.value);
        const closed = popover.show();
        list.measure();
        void closed.then(() => {
            list.destroy(); popover.destroy();
            if (generation !== this.generation) return;
            this.list = undefined; this.popover = undefined;
            this.input.setAttribute("aria-expanded", "false"); this.input.removeAttribute("aria-activedescendant");
            this.input.removeAttribute("aria-controls");
        });
    }

    private filter(text: string): void {
        if (!this.list) return;
        const query = text.toLocaleLowerCase();
        this.list.setItems(this.props.items.filter((item) => !item.disabled && (item.label ?? String(item.value)).toLocaleLowerCase().includes(query)));
        this.syncActiveDescendant();
    }

    private select(item: VirtualListItem, generation: number): void {
        if (generation !== this.generation || item.disabled) return;
        this.input.value = item.label ?? String(item.value);
        try {
            this.props.onChange?.(item.value, item);
        } finally {
            this.close();
            this.restoringFocus = true;
            this.input.focus();
            this.restoringFocus = false;
        }
    }

    private onKeyDown(event: KeyboardEvent): void {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault(); this.open(); this.list?.moveActive(event.key === "ArrowDown" ? 1 : -1); this.syncActiveDescendant();
        } else if (event.key === "Enter" && this.list) {
            event.preventDefault(); const item = this.list.getActiveItem(); if (item && !item.disabled) this.select(item, this.generation);
        } else if (event.key === "Escape" && this.popover) {
            event.preventDefault(); this.close();
        }
    }

    private syncActiveDescendant(): void {
        const index = this.list?.activeIndex ?? -1;
        const id = index < 0 ? undefined : this.list?.optionId(index);
        if (id) this.input.setAttribute("aria-activedescendant", id);
        else this.input.removeAttribute("aria-activedescendant");
    }

    private close(): void {
        const popover = this.popover; const list = this.list;
        if (!popover) return;
        ++this.generation; this.popover = undefined; this.list = undefined;
        this.input.setAttribute("aria-expanded", "false"); this.input.removeAttribute("aria-activedescendant");
        this.input.removeAttribute("aria-controls");
        popover.close(); list?.destroy(); popover.destroy();
    }

    override dispose(): void { this.close(); super.dispose(); }
}
