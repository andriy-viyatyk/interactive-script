import type { ViewMessage } from "../../../../shared/ViewMessage";

export type OutputChange =
    | { type: "append"; index: number }
    | { type: "replace"; index: number }
    | { type: "clear" }
    | { type: "running"; running: boolean }
    | { type: "state"; commandId: string; key: string };

export class OutputModel {
    readonly entries: ViewMessage[] = [];
    private readonly indexById = new Map<string, number>();
    private readonly states = new Map<string, Map<string, unknown>>();
    private readonly listeners = new Set<(change: OutputChange) => void>();
    isRunning = false;

    subscribe(listener: (change: OutputChange) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    append(message: ViewMessage): void {
        const index = this.indexById.get(message.commandId);
        if (index !== undefined) {
            this.entries[index] = message;
            this.emit({ type: "replace", index });
            return;
        }
        const nextIndex = this.entries.length;
        this.indexById.set(message.commandId, nextIndex);
        this.entries.push(message);
        this.emit({ type: "append", index: nextIndex });
    }

    updateMessage(message: ViewMessage): void {
        const index = this.indexById.get(message.commandId);
        if (index === undefined) return;
        this.entries[index] = message;
        this.emit({ type: "replace", index });
    }

    clear(): void {
        this.entries.length = 0;
        this.indexById.clear();
        this.states.clear();
        this.emit({ type: "clear" });
    }

    setRunning(running: boolean): void {
        if (this.isRunning === running) return;
        this.isRunning = running;
        this.emit({ type: "running", running });
    }

    getState<T>(commandId: string, key: string, initial: T): T {
        const state = this.states.get(commandId);
        return (state?.has(key) ? state.get(key) : initial) as T;
    }

    setState<T>(commandId: string, key: string, value: T): void {
        let state = this.states.get(commandId);
        if (!state) {
            state = new Map();
            this.states.set(commandId, state);
        }
        if (state.has(key) && state.get(key) === value) return;
        state.set(key, value);
        this.emit({ type: "state", commandId, key });
    }

    private emit(change: OutputChange): void {
        for (const listener of this.listeners) listener(change);
    }
}
