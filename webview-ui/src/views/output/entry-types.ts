import type { ViewMessage } from "../../../../shared/ViewMessage";

export interface EntryView {
    mount(parent: HTMLElement): void;
    update(entry: ViewMessage): void;
    dispose(): void;
}

export interface EntryContext {
    sendReply(message: ViewMessage): void;
    replayMessage(message: ViewMessage): void;
    updateEntry(message: ViewMessage): void;
    getState<T>(key: string, initial: T): T;
    setState<T>(key: string, value: T): void;
    rowHeightChanged(): void;
}

export type EntryFactory = (entry: ViewMessage, context: EntryContext) => EntryView;
