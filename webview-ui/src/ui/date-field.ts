import { h } from "./dom";
import { View } from "./view";
import "./date-field.css";

export interface DateFieldOptions { value?: string; disabled?: boolean; onChange?: (value: string) => void; }

export class DateField extends View<DateFieldOptions> {
    readonly input: HTMLInputElement;
    constructor(options: DateFieldOptions = {}) {
        const input = h("input", { type: "date", className: "kit-date-field", "aria-label": "Date" });
        input.dataset.type = "date-field";
        input.dataset.inputRole = "date";
        super(input, options); this.input = input;
        this.listen(input, "input", () => this.props.onChange?.(input.value));
        this.listen(input, "change", () => this.props.onChange?.(input.value));
    }
    protected onUpdate(options: DateFieldOptions): void {
        if (this.input.value !== (options.value ?? "")) this.input.value = options.value ?? "";
        this.input.disabled = options.disabled ?? false;
        this.input.dataset.disabled = String(this.input.disabled);
    }
}
