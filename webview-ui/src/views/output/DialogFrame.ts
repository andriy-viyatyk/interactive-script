import type { UiText, ViewMessage } from "../../../../shared/ViewMessage";
import { uiTextToString } from "../../../../shared/ViewMessage";
import { createKitButton, type Button } from "../../ui/button";
import { CheckIcon } from "../../ui/icons";
import { applyUiStyles, renderUiText } from "../../ui/ui-text";
import { createEntryFrame, createEntryHeader } from "./EntryFrame";
import type { EntryContext } from "./entry-types";

export interface AnswerButton { label: UiText; value: string; requiresValue: boolean; }

export function answerButtons(value?: UiText[], defaults: string[] = ["!Proceed"]): AnswerButton[] {
    const source: UiText[] = value?.length ? value : defaults;
    return source.map((label) => {
        let visible = label;
        let requiresValue = false;
        if (typeof label === "string" && label.startsWith("!")) {
            visible = label.slice(1); requiresValue = true;
        } else if (Array.isArray(label) && label.length) {
            const first = label[0];
            if (typeof first === "string" && first.startsWith("!")) {
                visible = [first.slice(1), ...label.slice(1)]; requiresValue = true;
            } else if (typeof first === "object" && first.text.startsWith("!")) {
                visible = [{ ...first, text: first.text.slice(1) }, ...label.slice(1)]; requiresValue = true;
            }
        }
        return { label: visible, value: uiTextToString(visible), requiresValue };
    });
}

export class DialogFrame {
    readonly root: HTMLDivElement;
    readonly body: HTMLDivElement;
    readonly buttonRow: HTMLDivElement;
    readonly hint: HTMLDivElement;
    private answerInFlight = false;
    private buttons: HTMLButtonElement[] = [];
    private buttonViews: Button[] = [];
    private answered = false;

    constructor(private readonly context: EntryContext, private message: ViewMessage, options: {
        title?: UiText; inline?: boolean; active?: boolean; buttons?: UiText[]; defaults?: string[];
        bodyStyles?: Record<string, string | number>; requiredHint?: string;
        required?: () => boolean; onAnswer: (button: string) => ViewMessage | undefined | Promise<ViewMessage | undefined>;
    }) {
        this.root = createEntryFrame({ active: options.active, inline: options.inline });
        this.root.classList.add("output-dialog");
        const header = createEntryHeader(options.title);
        if (header) this.root.append(header);
        this.body = document.createElement("div");
        this.body.className = "output-dialog-body";
        if (options.bodyStyles) applyUiStyles(this.body, options.bodyStyles);
        this.buttonRow = document.createElement("div");
        this.buttonRow.className = "dialog-buttons";
        this.buttonRow.classList.toggle("inline", options.inline ?? false);
        this.buttonRow.dataset.entryButtons = "";
        this.hint = document.createElement("div");
        this.hint.className = "dialog-required-hint";
        this.root.append(this.body, this.hint, this.buttonRow);
        this.renderButtons(options.buttons, options.defaults ?? ["!Proceed"], options.required ?? (() => false), options.requiredHint, options.onAnswer);
        this.answered = options.active === false;
        this.root.dataset.entryState = this.answered ? "answered" : "open";
        this.setAnswered(this.answered);
    }

    update(message: ViewMessage, buttons: UiText[] | undefined, defaults: string[], required: () => boolean, requiredHint: string | undefined, onAnswer: (button: string) => ViewMessage | undefined | Promise<ViewMessage | undefined>): void {
        this.message = message;
        const hasAnswer = Boolean((message.data as { resultButton?: string; result?: unknown } | undefined)?.resultButton ||
            ((message.command === "input.buttons" || message.command === "input.confirm" || message.command === "inline.confirm") && (message.data as { result?: unknown } | undefined)?.result));
        this.setAnswered(hasAnswer);
        this.renderButtons(buttons, defaults, required, requiredHint, onAnswer);
    }

    setAnswered(answered: boolean): void {
        this.answered = answered;
        this.root.dataset.entryState = answered ? "answered" : "open";
        for (const button of this.buttons) button.disabled = answered || (button.dataset.requiresValue === "true" && this.isRequired());
    }

    refreshRequired(required: boolean, hint?: string): void {
        this.hint.textContent = required ? hint ?? "" : "";
        this.hint.hidden = !required || !hint;
        for (const button of this.buttons) button.disabled = this.answered || (button.dataset.requiresValue === "true" && required);
    }

    dispose(): void {
        for (const button of this.buttonViews.splice(0)) button.dispose();
        this.buttons = [];
        this.root.remove();
    }

    private requiredCheck: () => boolean = () => false;
    private isRequired(): boolean { return this.requiredCheck(); }
    private renderButtons(buttons: UiText[] | undefined, defaults: string[], required: () => boolean, hint: string | undefined, onAnswer: (button: string) => ViewMessage | undefined | Promise<ViewMessage | undefined>): void {
        this.requiredCheck = required;
        for (const button of this.buttonViews.splice(0)) button.dispose();
        this.buttonRow.replaceChildren(); this.buttons = [];
        const definitions = answerButtons(buttons, defaults);
        for (const definition of definitions) {
            const button = createKitButton(definition.value, () => {
                if (this.answerInFlight || this.answered || (definition.requiresValue && required())) return;
                this.answerInFlight = true;
                void Promise.resolve(onAnswer(definition.value)).then((reply) => {
                    if (reply && this.root.isConnected) {
                        this.context.replayMessage(reply);
                        this.context.updateEntry(reply);
                    }
                }).catch((error: unknown) => { console.error("Could not answer Script UI input", error); }).finally(() => { this.answerInFlight = false; });
            }, { disabled: this.answered || (definition.requiresValue && required()) });
            const element = button.mount() as HTMLButtonElement;
            this.buttonViews.push(button);
            element.replaceChildren(renderUiText(definition.label));
            element.dataset.requiresValue = String(definition.requiresValue);
            const data = this.message.data as { result?: string; resultButton?: string } | undefined;
            element.dataset.selected = String(data?.resultButton === definition.value ||
                (["input.buttons", "input.confirm", "inline.confirm"].includes(this.message.command) && data?.result === definition.value));
            const selected = element.dataset.selected === "true";
            if (selected) {
                const icon = document.createElement("span"); icon.className = "dialog-answer-check"; icon.innerHTML = CheckIcon;
                element.prepend(icon);
            }
            if (definition.requiresValue && required() && hint) element.title = hint;
            this.buttons.push(element); this.buttonRow.append(element);
        }
        this.refreshRequired(required(), hint);
    }
}
