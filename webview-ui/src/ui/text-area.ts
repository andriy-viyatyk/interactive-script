import { h } from "./dom";
import { View } from "./view";

export interface TextAreaOptions {
    value?: string; disabled?: boolean; placeholder?: string; rows?: number;
    onInput?: (value: string) => void; onChange?: (value: string) => void;
}

export class TextArea extends View<TextAreaOptions> {
    readonly textarea: HTMLTextAreaElement;
    constructor(options: TextAreaOptions = {}) {
        const textarea = h("textarea", { className: "kit-text-area", rows: options.rows ?? 1 });
        textarea.dataset.type = "text-area";
        super(textarea, options);
        this.textarea = textarea;
        this.listen(textarea, "input", () => { this.resize(); this.props.onInput?.(textarea.value); });
        this.listen(textarea, "change", () => this.props.onChange?.(textarea.value));
    }
    protected onUpdate(options: TextAreaOptions): void {
        if (this.textarea.value !== (options.value ?? "")) this.textarea.value = options.value ?? "";
        this.textarea.disabled = options.disabled ?? false;
        this.textarea.dataset.disabled = String(this.textarea.disabled);
        this.textarea.placeholder = options.placeholder ?? "";
        this.resize();
    }
    private resize(): void {
        this.textarea.style.height = "auto";
        const style = getComputedStyle(this.textarea);
        const borders = Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth);
        this.textarea.style.height = `${this.textarea.scrollHeight + borders}px`;
    }
    get value(): string { return this.textarea.value; }
    set value(value: string) { this.textarea.value = value; this.resize(); }
}
