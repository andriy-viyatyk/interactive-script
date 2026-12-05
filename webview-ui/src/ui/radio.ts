import { h } from "./dom";
import { View } from "./view";
import type { UiText } from "../../../shared/ViewMessage";
import { renderUiText } from "./ui-text";

export interface RadioOptions { label: UiText; name: string; value: string; checked?: boolean; disabled?: boolean; onChange?: (value: string) => void; }
export class Radio extends View<RadioOptions> {
    readonly input: HTMLInputElement;
    private readonly label: HTMLLabelElement;
    constructor(options: RadioOptions) {
        const input = h("input", { type: "radio", name: options.name, value: options.value, className: "kit-radio" });
        input.dataset.type = "radio";
        const label = h("label", { className: "kit-choice" }, input, renderUiText(options.label));
        super(label, options); this.input = input; this.label = label;
        this.listen(input, "change", () => { this.syncGroup(); if (input.checked) this.props.onChange?.(input.value); });
    }
    protected onUpdate(options: RadioOptions): void {
        this.input.name = options.name; this.input.value = options.value; this.input.checked = options.checked ?? false;
        this.input.disabled = options.disabled ?? false; this.label.replaceChild(renderUiText(options.label), this.label.lastElementChild!);
        this.input.dataset.checked = String(this.input.checked);
        this.input.dataset.disabled = String(this.input.disabled);
        this.syncGroup();
    }
    private syncGroup(): void {
        this.input.dataset.checked = String(this.input.checked);
        this.input.dataset.disabled = String(this.input.disabled);
        for (const input of this.input.ownerDocument.querySelectorAll<HTMLInputElement>("input.kit-radio")) {
            if (input.name === this.input.name && input.form === this.input.form) {
                input.dataset.checked = String(input.checked);
                input.dataset.disabled = String(input.disabled);
            }
        }
    }
}
