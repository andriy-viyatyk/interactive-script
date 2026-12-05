import { uiTextToString, type UiText, type ViewMessage } from "../../../../shared/ViewMessage";
import { DateField } from "../../ui/date-field";
import { renderUiText } from "../../ui/ui-text";
import type { EntryContext, EntryView } from "./entry-types";
import { DialogFrame } from "./DialogFrame";
import "./dialog.css";

type Data = { title?: UiText; buttons?: UiText[]; result?: unknown; resultButton?: string };

function localCalendarDate(year: number, month: number, day: number): Date | undefined {
    if (year < 1 || year > 9999) return undefined;
    const date = new Date(0);
    date.setFullYear(year, month - 1, day);
    date.setHours(0, 0, 0, 0);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : undefined;
}

function parseDateValue(value: unknown): string {
    if (typeof value !== "string" || !value) return "";
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (dateOnly) {
        const year = Number(dateOnly[1]); const month = Number(dateOnly[2]); const day = Number(dateOnly[3]);
        return localCalendarDate(year, month, day) ? value : "";
    }
    const instant = new Date(value);
    if (Number.isNaN(instant.getTime())) return "";
    return `${instant.getFullYear().toString().padStart(4, "0")}-${(instant.getMonth() + 1).toString().padStart(2, "0")}-${instant.getDate().toString().padStart(2, "0")}`;
}

function localMidnightIso(value: string): string | undefined {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return undefined;
    const year = Number(match[1]); const month = Number(match[2]); const day = Number(match[3]);
    const date = localCalendarDate(year, month, day);
    if (!date) return undefined;
    return date.toISOString();
}

export class DateEntryView implements EntryView {
    private message: ViewMessage;
    private readonly frame: DialogFrame;
    private value: string;
    private field?: DateField;

    constructor(entry: ViewMessage, private readonly context: EntryContext) {
        this.message = entry;
        const data = (entry.data ?? {}) as Data;
        this.value = context.getState("date", parseDateValue(data.result));
        this.frame = new DialogFrame(context, entry, {
            title: entry.command === "inline.date" ? undefined : data.title, inline: entry.command === "inline.date", active: !data.resultButton,
            buttons: data.buttons, defaults: ["!Proceed"], required: () => !this.value,
            requiredHint: entry.command === "inline.date" ? "Select date to proceed." : "Please select a date",
            onAnswer: (button) => ({ ...this.message, data: { ...((this.message.data ?? {}) as Data), result: localMidnightIso(this.value), resultButton: button } }),
        });
    }

    mount(parent: HTMLElement): void { parent.append(this.frame.root); this.render(); this.focusInitial(); }
    update(entry: ViewMessage): void {
        this.message = entry;
        const data = (entry.data ?? {}) as Data;
        this.frame.update(entry, data.buttons, ["!Proceed"], () => !this.value, this.message.command === "inline.date" ? "Select date to proceed." : "Please select a date", (button) => ({ ...entry, data: { ...data, result: localMidnightIso(this.value), resultButton: button } }));
        this.render(); this.frame.setAnswered(Boolean(data.resultButton)); this.frame.root.dataset.active = String(!data.resultButton);
        this.context.rowHeightChanged();
    }
    dispose(): void { this.field?.dispose(); this.frame.dispose(); }

    private render(): void {
        this.field?.dispose();
        const data = (this.message.data ?? {}) as Data;
        const answered = Boolean(data.resultButton);
        this.frame.body.className = "output-dialog-body";
        this.frame.body.replaceChildren();
        if (this.message.command === "inline.date") this.frame.body.append(renderUiText(data.title));
        const field = new DateField({ value: this.value, disabled: answered, onChange: (value) => {
            this.value = parseDateValue(value);
            this.context.setState("date", this.value);
            this.frame.refreshRequired(!this.value, this.message.command === "inline.date" ? "Select date to proceed." : "Please select a date");
            this.context.rowHeightChanged();
        } });
        const element = field.mount(); element.dataset.inputRole = "date";
        element.setAttribute("aria-label", uiTextToString(data.title) || "Date");
        this.frame.body.append(element); this.field = field;
        this.context.setState("date", this.value);
    }
    private focusInitial(): void {
        if ((this.message.data as Data | undefined)?.resultButton || this.context.getState("focused", false)) return;
        const input = this.field?.input;
        if (input?.isConnected) { this.context.setState("focused", true); input.focus(); }
    }
}
