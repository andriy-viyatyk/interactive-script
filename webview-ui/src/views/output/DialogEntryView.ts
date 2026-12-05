import type { UiText, ViewMessage } from "../../../../shared/ViewMessage";
import { uiTextToString } from "../../../../shared/ViewMessage";
import { Checkbox } from "../../ui/checkbox";
import { Radio } from "../../ui/radio";
import { TextArea } from "../../ui/text-area";
import { applyUiStyles, renderUiText } from "../../ui/ui-text";
import type { EntryContext, EntryView } from "./entry-types";
import { DialogFrame } from "./DialogFrame";
import "./dialog.css";

type Item = { label: UiText; checked?: boolean };
type State = { text: string; items: Item[]; selected: string; };
type Data = { title?: UiText; message?: UiText; buttons?: UiText[]; bodyStyles?: Record<string, string | number>; result?: string | string[]; resultButton?: string; items?: Item[] };

export class DialogEntryView implements EntryView {
    private message: ViewMessage;
    private readonly state: State;
    private frame: DialogFrame;
    private readonly children: Array<{ dispose(): void }> = [];
    private focusable?: HTMLElement;

    constructor(entry: ViewMessage, private readonly context: EntryContext) {
        this.message = entry;
        const data = (entry.data ?? {}) as Data;
        this.state = context.getState("input", {
            text: typeof data.result === "string" ? data.result : "",
            items: (data.items ?? []).map((item) => ({ ...item })),
            selected: typeof data.result === "string" ? data.result : "",
        });
        this.frame = new DialogFrame(context, entry, {
            title: data.title,
            inline: entry.command.startsWith("inline."),
            active: !this.isAnswered(data),
            buttons: data.buttons,
            defaults: this.defaults(entry.command),
            bodyStyles: entry.command === "input.buttons" ? undefined : data.bodyStyles,
            required: () => this.isRequired(),
            requiredHint: this.requiredHint(entry.command),
            onAnswer: (button) => this.makeAnswer(button),
        });
        if (entry.command === "input.buttons" && data.bodyStyles) {
            applyUiStyles(this.frame.buttonRow, data.bodyStyles);
        }
    }

    mount(parent: HTMLElement): void { parent.append(this.frame.root); this.renderBody(); this.focusInitial(); }

    update(entry: ViewMessage): void {
        this.message = entry;
        const data = (entry.data ?? {}) as Data;
        this.frame.update(entry, data.buttons, this.defaults(entry.command), () => this.isRequired(), this.requiredHint(entry.command), (button) => this.makeAnswer(button));
        if (entry.command !== "input.buttons") this.frame.body.replaceChildren();
        this.renderBody();
        this.frame.root.dataset.active = String(!this.isAnswered(data));
        this.frame.setAnswered(this.isAnswered(data));
        this.context.rowHeightChanged();
    }

    dispose(): void { this.disposeChildren(); this.frame.dispose(); }

    private renderBody(): void {
        this.disposeChildren();
        const command = this.message.command;
        const data = (this.message.data ?? {}) as Data;
        if (command === "input.buttons") {
            this.frame.body.hidden = true;
            this.frame.buttonRow.classList.add("dialog-buttons-container");
            return;
        }
        this.frame.body.hidden = false;
        this.frame.buttonRow.classList.remove("dialog-buttons-container");
        this.frame.body.className = "output-dialog-body";
        if (command === "input.confirm" || command === "inline.confirm") {
            this.frame.body.classList.add("message");
            this.frame.body.append(renderUiText(data.message));
        } else if (command === "input.text") {
            const area = new TextArea({ value: this.state.text, rows: 1, onInput: (value) => this.setText(value) });
            const control = area.mount() as HTMLTextAreaElement;
            control.dataset.inputRole = "text"; control.setAttribute("aria-label", uiTextToString(data.title) || "Text");
            control.disabled = this.isAnswered(data);
            this.frame.body.append(area.root); this.children.push(area); this.focusable = control;
        } else if (command === "input.checkboxes") {
            this.frame.body.classList.add("choice-list");
            const items = this.state.items;
            items.forEach((item, index) => {
                const choice = new Checkbox({ label: item.label, checked: Boolean(item.checked), disabled: this.isAnswered(data), onChange: (checked) => this.setChecked(index, checked) });
                const element = choice.mount(); element.querySelector("input")!.dataset.inputRole = "checkbox";
                element.querySelector("input")!.setAttribute("aria-label", uiTextToString(item.label));
                this.frame.body.append(element); this.children.push(choice); this.focusable ??= element.querySelector("input") ?? undefined;
            });
        } else if (command === "input.radioboxes") {
            this.frame.body.classList.add("choice-list");
            const items = (data.items ?? []) as unknown as UiText[];
            items.forEach((label, index) => {
                const value = uiTextToString(label);
                const radio = new Radio({ label, value, name: `output-radio-${this.message.commandId}`, checked: this.state.selected === value, disabled: this.isAnswered(data), onChange: (selected) => this.setSelected(selected) });
                const element = radio.mount(); element.querySelector("input")!.dataset.inputRole = "radio";
                element.querySelector("input")!.setAttribute("aria-label", value);
                this.frame.body.append(element); this.children.push(radio); this.focusable ??= element.querySelector("input") ?? undefined;
                if (index === 0 && !this.state.selected && !this.isAnswered(data)) radio.input.checked = false;
            });
        }
        this.context.setState("input", this.state);
    }

    private makeAnswer(button: string): ViewMessage {
        const data = (this.message.data ?? {}) as Data;
        const next = { ...data } as Record<string, unknown>;
        if (this.message.command === "input.buttons" || this.message.command === "input.confirm" || this.message.command === "inline.confirm") next.result = button;
        else {
            next.resultButton = button;
            if (this.message.command === "input.text") next.result = this.state.text;
            else if (this.message.command === "input.checkboxes") {
                next.items = this.state.items.map((item) => ({ ...item }));
                next.result = this.state.items.filter((item) => item.checked).map((item) => uiTextToString(item.label));
            } else if (this.message.command === "input.radioboxes") next.result = this.state.selected || undefined;
        }
        return { ...this.message, data: next };
    }

    private setText(value: string): void { this.state.text = value; this.context.setState("input", this.state); this.frame.refreshRequired(this.isRequired(), this.requiredHint(this.message.command)); this.context.rowHeightChanged(); }
    private setChecked(index: number, checked: boolean): void {
        if (this.state.items[index]) this.state.items[index] = { ...this.state.items[index], checked };
        this.context.setState("input", this.state);
        this.frame.refreshRequired(this.isRequired(), this.requiredHint(this.message.command));
        this.context.rowHeightChanged();
    }
    private setSelected(value: string): void {
        this.state.selected = value; this.context.setState("input", this.state);
        this.frame.refreshRequired(this.isRequired(), this.requiredHint(this.message.command));
        this.context.rowHeightChanged();
    }
    private isRequired(): boolean {
        if (this.message.command === "input.text") return !this.state.text;
        if (this.message.command === "input.checkboxes") return !this.state.items.some((item) => item.checked);
        if (this.message.command === "input.radioboxes") return !this.state.selected;
        return false;
    }
    private requiredHint(command: string): string | undefined {
        return ({ "input.text": "Input text to proceed.", "input.checkboxes": "Select at least one checkbox", "input.radioboxes": "Select one of the options to proceed." })[command];
    }
    private defaults(command: string): string[] { return command === "input.buttons" ? ["Proceed"] : command === "input.confirm" || command === "inline.confirm" ? ["No", "Yes"] : ["!Proceed"]; }
    private isAnswered(data: Data): boolean { return commandUsesResultOnly(this.message.command) ? Boolean(data.result) : Boolean(data.resultButton); }
    private focusInitial(): void {
        if (this.isAnswered((this.message.data ?? {}) as Data) || this.context.getState("focused", false)) return;
        const target = this.focusable ?? this.frame.buttonRow.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? undefined;
        if (target?.isConnected) { this.context.setState("focused", true); target.focus(); }
    }
    private disposeChildren(): void { for (const child of this.children.splice(0)) child.dispose(); this.focusable = undefined; }
}

function commandUsesResultOnly(command: string): boolean { return command === "input.buttons" || command === "input.confirm" || command === "inline.confirm"; }
