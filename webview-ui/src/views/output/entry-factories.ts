import type { ViewMessage } from "../../../../shared/ViewMessage";
import { GridEntryView } from "./GridEntryView";
import { LogEntryView } from "./LogEntryView";
import { ProgressEntryView } from "./ProgressEntryView";
import type { EntryContext, EntryFactory } from "./entry-types";
import { TextEntryView } from "./TextEntryView";
import { DialogEntryView } from "./DialogEntryView";
import { InlineEntryView } from "./InlineEntryView";
import { FileEntryView } from "./FileEntryView";
import { DateEntryView } from "./DateEntryView";
import { GridInputEntryView } from "./GridInputEntryView";
import { SelectRecordEntryView } from "./SelectRecordEntryView";

export const entryFactories = new Map<string, EntryFactory>();
for (const command of ["log.log", "log.text", "log.info", "log.warn", "log.error", "log.success"]) {
    entryFactories.set(command, (entry) => new LogEntryView(entry));
}
entryFactories.set("output.text", (entry, context) => new TextEntryView(entry, context));
entryFactories.set("output.progress", (entry) => new ProgressEntryView(entry));
entryFactories.set("output.grid", (entry, context) => new GridEntryView(entry, context));

for (const command of ["input.buttons", "input.confirm", "input.text", "input.checkboxes", "input.radioboxes", "inline.confirm"]) {
    entryFactories.set(command, (entry, context) => new DialogEntryView(entry, context));
}
for (const command of ["input.date", "inline.date"]) {
    entryFactories.set(command, (entry, context) => new DateEntryView(entry, context));
}
for (const command of ["inline.text", "inline.select"]) {
    entryFactories.set(command, (entry, context) => new InlineEntryView(entry, context));
}
for (const command of ["file.showOpen", "file.showOpenFolder", "file.showSave"]) {
    entryFactories.set(command, (entry, context) => new FileEntryView(entry, context));
}

entryFactories.set("input.grid", (entry, context) => new GridInputEntryView(entry, context));
entryFactories.set("input.selectRecord", (entry, context) => new SelectRecordEntryView(entry, context));

export function hasEntryFactory(command: string): boolean { return entryFactories.has(command); }

export function createEntry(entry: ViewMessage, context: EntryContext) {
    const factory = entryFactories.get(entry.command);
    return factory?.(entry, context);
}
