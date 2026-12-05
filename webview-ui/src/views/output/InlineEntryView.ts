import type { UiText, ViewMessage } from "../../../../shared/ViewMessage";
import { uiTextToString } from "../../../../shared/ViewMessage";
import { ComboSelect } from "../../ui/combo-select";
import { createKitIconButton } from "../../ui/button";
import { svgIcons } from "../../ui/icons";
import { TextField } from "../../ui/text-field";
import { renderUiText } from "../../ui/ui-text";
import type { EntryContext, EntryView } from "./entry-types";
import { DialogFrame } from "./DialogFrame";
import "./dialog.css";

type Data = { title?: UiText; label?: UiText; buttons?: UiText[]; options?: unknown[]; labelKey?: string; result?: unknown; resultButton?: string };
type InlineState = { text: string; selectedIndex: number | null };

function findInitialOption(options: unknown[], result: unknown): number {
    return options.findIndex((option) => {
        if (option === result) return true;
        if (!option || !result || typeof option !== "object" || typeof result !== "object") return false;
        return JSON.stringify(option) === JSON.stringify(result);
    });
}

export class InlineEntryView implements EntryView {
    private message: ViewMessage;
    private readonly state: InlineState;
    private readonly frame: DialogFrame;
    private control?: TextField | ComboSelect;
    private clearButton?: ReturnType<typeof createKitIconButton>;

    constructor(entry: ViewMessage, private readonly context: EntryContext) {
        this.message = entry;
        const data = (entry.data ?? {}) as Data;
        const options = data.options ?? [];
        const initialIndex = findInitialOption(options, data.result);
        this.state = context.getState("inline", {
            text: typeof data.result === "string" ? data.result : "",
            selectedIndex: initialIndex >= 0 ? initialIndex : null,
        });
        this.frame = new DialogFrame(context, entry, {
            inline: true, active: !data.resultButton, buttons: data.buttons, defaults: ["!Proceed"],
            required: () => this.isRequired(), requiredHint: this.requiredHint(),
            onAnswer: (button) => this.answer(button),
        });
    }

    mount(parent: HTMLElement): void { parent.append(this.frame.root); this.render(); this.focusInitial(); }
    update(entry: ViewMessage): void {
        this.message = entry;
        const data = (entry.data ?? {}) as Data;
        this.frame.update(entry, data.buttons, ["!Proceed"], () => this.isRequired(), this.requiredHint(), (button) => this.answer(button));
        this.render(); this.frame.setAnswered(Boolean(data.resultButton)); this.frame.root.dataset.active = String(!data.resultButton);
        this.context.rowHeightChanged();
    }
    dispose(): void { this.disposeControl(); this.frame.dispose(); }

    private render(): void {
        this.disposeControl();
        const data = (this.message.data ?? {}) as Data;
        const answered = Boolean(data.resultButton);
        this.frame.body.className = "output-dialog-body output-inline-body";
        this.frame.body.replaceChildren();
        const label = renderUiText(data.title ?? data.label);
        label.classList.add("output-inline-label");
        this.frame.body.append(label);
        if (this.message.command === "inline.text") {
            const clear = createKitIconButton(svgIcons.CloseIcon, () => this.editText(""), { title: "Clear text", disabled: answered });
            clear.root.tabIndex = -1;
            clear.root.classList.add("inline-text-clear");
            clear.root.hidden = !this.state.text;
            this.clearButton = clear;
            const field = new TextField({ value: this.state.text, disabled: answered, endButtons: [clear], onInput: (value) => this.editText(value) });
            field.input.dataset.inputRole = "text"; field.input.setAttribute("aria-label", uiTextToString(data.title) || "Text");
            field.input.addEventListener("keydown", this.onEnter);
            this.frame.body.append(field.root); this.control = field;
        } else {
            const options = data.options ?? [];
            const key = data.labelKey ?? "label";
            const items = options.map((option, index) => ({
                value: `option-${index}`,
                label: typeof option === "string" ? option : option && typeof option === "object" ? String((option as Record<string, unknown>)[key] ?? "") : "",
            }));
            const combo = new ComboSelect({
                items, value: this.state.selectedIndex === null ? undefined : `option-${this.state.selectedIndex}`,
                disabled: answered, onChange: (value) => {
                    const index = Number(String(value).replace("option-", ""));
                    if (!Number.isInteger(index) || index < 0 || index >= options.length) return;
                    this.state.selectedIndex = index;
                    this.context.setState("inline", this.state);
                    this.frame.refreshRequired(this.isRequired(), this.requiredHint());
                    this.context.rowHeightChanged();
                },
            });
            combo.input.dataset.inputRole = "select"; combo.input.setAttribute("aria-label", uiTextToString(data.label) || "Select an option");
            this.frame.body.append(combo.mount()); this.control = combo;
        }
        this.context.setState("inline", this.state);
        this.frame.refreshRequired(this.isRequired(), this.requiredHint());
    }

    private readonly onEnter = (event: KeyboardEvent): void => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        const buttons = [...this.frame.buttonRow.querySelectorAll<HTMLButtonElement>("button")];
        const marked = buttons.filter((button) => button.dataset.requiresValue === "true");
        (marked.length ? marked.find((button) => !button.disabled) : buttons.find((button) => !button.disabled))?.click();
    };
    private editText(value: string): void {
        this.state.text = value; this.context.setState("inline", this.state);
        if (this.clearButton) this.clearButton.root.hidden = !value;
        this.frame.refreshRequired(this.isRequired(), this.requiredHint());
        this.context.rowHeightChanged();
    }
    private answer(button: string): ViewMessage {
        const data = (this.message.data ?? {}) as Data;
        let result: unknown;
        if (this.message.command === "inline.text") result = this.state.text;
        else {
            const options = data.options ?? [];
            result = this.state.selectedIndex === null ? undefined : options[this.state.selectedIndex];
        }
        return { ...this.message, data: { ...data, result, resultButton: button } };
    }
    private isRequired(): boolean { return this.message.command === "inline.text" ? !this.state.text : this.state.selectedIndex === null; }
    private requiredHint(): string { return this.message.command === "inline.text" ? "Input text to proceed." : "Select option to proceed."; }
    private focusInitial(): void {
        if ((this.message.data as Data | undefined)?.resultButton || this.context.getState("focused", false)) return;
        const input = this.control instanceof TextField ? this.control.input : this.control?.input;
        if (input?.isConnected) { this.context.setState("focused", true); input.focus(); }
    }
    private disposeControl(): void {
        if (this.control instanceof TextField) this.control.input.removeEventListener("keydown", this.onEnter);
        this.control?.dispose(); this.clearButton?.dispose(); this.control = undefined; this.clearButton = undefined;
    }
}
