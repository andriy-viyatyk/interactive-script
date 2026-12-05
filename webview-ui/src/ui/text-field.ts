import { h } from "./dom";
import { View } from "./view";
import type { IconButton } from "./button";

export interface TextFieldOptions {
    value?: string; disabled?: boolean; placeholder?: string;
    onInput?: (value: string) => void; onChange?: (value: string) => void;
    endButtons?: readonly IconButton[];
}

export class TextField extends View<TextFieldOptions> {
    readonly input: HTMLInputElement;
    constructor(options: TextFieldOptions = {}) {
        const input = h("input", { type: "text", className: "kit-text-field" });
        input.dataset.type = "text-field";
        const root = h("div", { className: "kit-text-field-wrap" }, input);
        super(root, options);
        this.input = input;
        for (const button of options.endButtons ?? []) {
            this.child(button);
            root.appendChild(button.mount());
        }
        this.listen(input, "input", () => this.props.onInput?.(input.value));
        this.listen(input, "change", () => this.props.onChange?.(input.value));
    }
    protected onUpdate(options: TextFieldOptions): void {
        if (this.input.value !== (options.value ?? "")) this.input.value = options.value ?? "";
        this.input.disabled = options.disabled ?? false;
        this.input.dataset.disabled = String(this.input.disabled);
        this.input.placeholder = options.placeholder ?? "";
        this.root.toggleAttribute("data-disabled", this.input.disabled);
    }
    get value(): string { return this.input.value; }
    set value(value: string) { this.input.value = value; }
    setDisabled(disabled: boolean): void {
        this.input.disabled = disabled;
        this.input.dataset.disabled = String(disabled);
        this.root.toggleAttribute("data-disabled", disabled);
    }
}
