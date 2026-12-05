import { h } from "./dom";
import { View } from "./view";
import type { UiText } from "../../../shared/ViewMessage";
import { renderUiText } from "./ui-text";

export interface CheckboxOptions { label: UiText; checked?: boolean; disabled?: boolean; onChange?: (checked: boolean) => void; }
export class Checkbox extends View<CheckboxOptions> {
    readonly input: HTMLInputElement;
    private readonly label: HTMLLabelElement;
    constructor(options: CheckboxOptions) {
        const input = h("input", { type: "checkbox" });
        input.dataset.type = "checkbox";
        const label = h("label", { className: "kit-choice" }, input, renderUiText(options.label));
        super(label, options); this.input = input; this.label = label;
        this.listen(input, "change", () => { this.syncState(); this.props.onChange?.(input.checked); });
    }
    protected onUpdate(options: CheckboxOptions): void {
        this.input.checked = options.checked ?? false; this.input.disabled = options.disabled ?? false;
        this.label.replaceChild(renderUiText(options.label), this.label.lastElementChild!);
        this.syncState();
    }
    get checked(): boolean { return this.input.checked; }
    private syncState(): void {
        this.input.dataset.checked = String(this.input.checked);
        this.input.dataset.disabled = String(this.input.disabled);
    }
}
