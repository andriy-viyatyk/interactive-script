import { randomUUID } from "crypto";
import { newMessage, type Command, type ViewMessage } from "../../shared/ViewMessage";
import { isLogCommand } from "../../shared/commands/log";
import { isOutputCommand, isOutputClearCommand } from "../../shared/commands/output";
import { isConfirmCommand } from "../../shared/commands/input-confirm";
import { isTextInputCommand } from "../../shared/commands/input-text";
import { isButtonsCommand } from "../../shared/commands/input-buttons";
import { isCheckboxesCommand } from "../../shared/commands/input-checkboxes";
import { isRadioboxesCommand } from "../../shared/commands/input-radioboxes";
import { isSelectRecordCommand } from "../../shared/commands/input-selectRecord";
import { isDateInputCommand } from "../../shared/commands/input-date";
import { isInputGridCommand } from "../../shared/commands/input-grid";
import { isSelectCommand } from "../../shared/commands/inline-select";
import { isInlineConfirmCommand } from "../../shared/commands/inline-confirm";
import { isInlineTextCommand } from "../../shared/commands/inline-text";
import { isInlineDateInputCommand } from "../../shared/commands/inline-date";
import { isGridCommand } from "../../shared/commands/output-grid";
import { isTextCommand } from "../../shared/commands/output-text";
import { isProgressCommand } from "../../shared/commands/output-progress";

type PanelEntry = string | { command: string; data?: unknown; commandId?: string };
type EntryError = Error & { code: string };

const allowed = new Set([
    "log.text", "log.log", "log.info", "log.success", "log.warn", "log.error",
    "output", "output.clear", "output.grid", "output.text", "output.progress",
    "input.confirm", "input.text", "input.buttons", "input.checkboxes", "input.radioboxes",
    "input.selectRecord", "input.date", "input.grid", "inline.select", "inline.confirm",
    "inline.text", "inline.date",
]);

function invalid(message: string): EntryError {
    return Object.assign(new Error(message), { code: "invalid-input" });
}

function isObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function optionalArray(data: Record<string, unknown>, key: string): boolean {
    return !Object.prototype.hasOwnProperty.call(data, key) || Array.isArray(data[key]);
}

function validatePayload(message: ViewMessage): void {
    const data = message.data;
    if (isLogCommand(message)) {
        if (!(typeof data === "string" || (Array.isArray(data) && data.every((block) => typeof block === "string" || (isObject(block) && typeof block.text === "string"))))) throw invalid(`${message.command} data must be text or text blocks.`);
        return;
    }
    if (isOutputCommand(message)) {
        if (data !== undefined && typeof data !== "string") throw invalid("output data must be a string.");
        return;
    }
    if (isOutputClearCommand(message)) {
        if (data !== undefined) throw invalid("output.clear does not accept data.");
        return;
    }
    if (isProgressCommand(message)) {
        if (!isObject(data)) throw invalid("output.progress data must be an object.");
        return;
    }
    if (isGridCommand(message) || isTextCommand(message)) {
        if (!isObject(data)) throw invalid(`${message.command} data must be an object.`);
        if (isGridCommand(message) && (!optionalArray(data, "data") || !optionalArray(data, "columns"))) throw invalid("output.grid data and columns must be arrays when supplied.");
        return;
    }
    if (isButtonsCommand(message) || isCheckboxesCommand(message) || isRadioboxesCommand(message) || isSelectRecordCommand(message) || isInputGridCommand(message)) {
        if (!isObject(data)) throw invalid(`${message.command} data must be an object.`);
        for (const key of ["buttons", "items", "records", "columns", "result"]) if (!optionalArray(data, key)) throw invalid(`${message.command} ${key} must be an array when supplied.`);
        if (isCheckboxesCommand(message) && !Array.isArray(data.items)) throw invalid("input.checkboxes items must be an array.");
        if (isCheckboxesCommand(message) && Array.isArray(data.items) && !data.items.every(isObject)) throw invalid("input.checkboxes items must contain objects.");
        return;
    }
    if (isConfirmCommand(message) || isTextInputCommand(message) || isDateInputCommand(message) || isInlineConfirmCommand(message) || isInlineTextCommand(message) || isInlineDateInputCommand(message)) {
        if (!isObject(data) || !optionalArray(data, "buttons")) throw invalid(`${message.command} data must be an object and buttons must be an array when supplied.`);
        return;
    }
    if (isSelectCommand(message)) {
        if (!isObject(data) || !optionalArray(data, "options") || !optionalArray(data, "buttons")) throw invalid("inline.select data must be an object with array options and buttons when supplied.");
        return;
    }
    throw invalid(`Unsupported panel command: ${message.command}`);
}

function assertJsonSafe(value: unknown): void {
    try {
        const json = JSON.stringify(value, (_key, nested) => {
            if (nested === undefined || typeof nested === "function" || typeof nested === "symbol" || typeof nested === "bigint") throw new Error();
            return nested;
        });
        if (json === undefined) throw new Error();
        JSON.parse(json);
    } catch {
        throw invalid("Entry data must be JSON serializable.");
    }
}

export function normalizePanelEntries(input: unknown): ViewMessage<any, string>[] {
    if (!Array.isArray(input)) throw invalid("push expects one array of entries.");
    return input.map((entry: PanelEntry) => {
        if (typeof entry === "string") return newMessage("log.log", entry);
        if (!isObject(entry)) throw invalid("Each entry must be a string or message object.");
        const keys = Object.keys(entry);
        if (keys.some((key) => !["command", "data", "commandId"].includes(key))) throw invalid("Message entries may contain only command, data, and commandId.");
        if (typeof entry.command !== "string" || !allowed.has(entry.command)) throw invalid(`Unsupported panel command: ${String(entry.command)}.`);
        if (entry.commandId !== undefined && (typeof entry.commandId !== "string" || !entry.commandId.trim())) throw invalid("commandId must be a nonempty string.");
        if (Object.prototype.hasOwnProperty.call(entry, "data")) assertJsonSafe(entry.data);
        const message = newMessage(entry.command as Command, entry.data, entry.commandId || randomUUID());
        validatePayload(message);
        return message;
    });
}
