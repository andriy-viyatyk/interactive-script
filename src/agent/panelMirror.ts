import type { ViewMessage } from "../../shared/ViewMessage";

const MAX_ENTRIES = 2_000;
const MAX_AGENT_OWNERSHIP = 2_000;
const dialogCommands = new Set([
    "input.confirm", "input.text", "input.buttons", "input.checkboxes", "input.radioboxes",
    "input.selectRecord", "input.date", "input.grid", "inline.select", "inline.confirm",
    "inline.text", "inline.date",
]);

type Owner = "agent" | "script";
type DialogRecord = { owner: Owner; command: string; answered?: unknown };
type DialogAnswer = { answered: true; result: unknown } | { answered: false };
type Waiter = { resolve: (value: DialogAnswer) => void; timer: ReturnType<typeof setTimeout> };

function cloneMessage(message: ViewMessage<any, string>): ViewMessage<any, string> {
    return JSON.parse(JSON.stringify(message)) as ViewMessage<any, string>;
}

export class PanelMirror {
    private order: string[] = [];
    private messages = new Map<string, ViewMessage<any, string>>();
    private owners = new Map<string, Owner>();
    private dialogs = new Map<string, DialogRecord>();
    private agentOwnership = new Set<string>();
    private waiters = new Map<string, Set<Waiter>>();
    private runningFile: string | null = null;

    get runningScriptFile(): string | null { return this.runningFile; }
    get entryCount(): number { return this.order.length; }
    get openDialogs(): string[] {
        return [...this.dialogs].filter(([, result]) => result.answered === undefined).map(([id]) => id);
    }

    reset() {
        this.clearWaiters();
        this.order = [];
        this.messages.clear();
        this.owners.clear();
        this.dialogs.clear();
        this.agentOwnership.clear();
        this.runningFile = null;
    }

    clearEntries() {
        this.order = [];
        this.messages.clear();
        this.owners.clear();
        this.dialogs.clear();
        this.clearWaiters();
        // Agent reply ownership remains until a late reply is consumed or this view is recreated.
    }

    canOwnAgent(ids: string[]): boolean {
        const additional = new Set(ids.filter((id) => !this.agentOwnership.has(id))).size;
        return this.agentOwnership.size + additional <= MAX_AGENT_OWNERSHIP;
    }

    posted(message: ViewMessage<any, string>, owner: Owner = "script") {
        if (!message || typeof message.command !== "string") return;
        if (message.command === "script.start") {
            this.runningFile = typeof message.data === "string" ? message.data : null;
            return;
        }
        if (message.command === "script.stop") {
            this.runningFile = null;
            // A stopped script can no longer receive answers: its unanswered dialogs are not open any more.
            for (const [id, dialog] of this.dialogs) {
                if (dialog.owner === "script" && dialog.answered === undefined) this.dialogs.delete(id);
            }
            return;
        }
        if (message.command === "view.ready" || message.command === "ping") return;
        if (message.command === "clear") {
            this.clearEntries();
            return;
        }
        const id = message.commandId;
        if (!id) return;
        if (owner === "script") this.agentOwnership.delete(id);
        const previous = this.messages.get(id);
        if (previous && previous.command !== message.command && owner === "agent") return;
        const snapshot = cloneMessage(message);
        if (previous) {
            this.messages.set(id, snapshot);
            this.owners.set(id, owner);
        } else {
            this.order.push(id);
            this.messages.set(id, snapshot);
            this.owners.set(id, owner);
            if (this.order.length > MAX_ENTRIES) {
                const oldest = this.order.shift();
                if (oldest) {
                    this.messages.delete(oldest);
                    this.owners.delete(oldest);
                    this.dialogs.delete(oldest);
                }
            }
        }
        if (dialogCommands.has(message.command)) {
            this.dialogs.set(id, { owner, command: message.command });
            if (owner === "agent") this.agentOwnership.add(id);
        }
    }

    receiveDialogReply(message: ViewMessage<any, string>): boolean {
        const id = message.commandId;
        if (!id) return false;
        const dialog = this.dialogs.get(id);
        if (dialog && dialog.command === message.command && dialog.answered === undefined) {
            dialog.answered = message.data;
            // Keep read()/entries() in step with the webview, which shows the answered dialog in place.
            if (this.messages.has(id)) {
                const answered = cloneMessage(message) as ViewMessage<any, string> & { isResponse?: boolean };
                delete answered.isResponse;
                this.messages.set(id, answered);
            }
            this.settle(id, { answered: true, result: cloneMessage(message).data });
        }
        if (this.agentOwnership.has(id) && (!dialog || (dialog.owner === "agent" && dialog.command === message.command))) {
            this.agentOwnership.delete(id);
            return true;
        }
        return false;
    }

    prepareAgent(messages: ViewMessage<any, string>[]): { ok: true } | { ok: false; error: string; code: string } {
        const seen = new Map<string, string>();
        for (const message of messages) {
            const duplicate = seen.get(message.commandId);
            if (duplicate && duplicate !== message.command) return { ok: false, error: `Command ID collision: ${message.commandId}`, code: "id-collision" };
            seen.set(message.commandId, message.command);
            const existing = this.messages.get(message.commandId);
            if (existing && existing.command !== message.command) return { ok: false, error: `Command ID belongs to ${existing.command}: ${message.commandId}`, code: "id-collision" };
            if (existing && this.owners.get(message.commandId) !== "agent") return { ok: false, error: `Command ID belongs to an existing panel entry: ${message.commandId}`, code: "id-collision" };
            if (this.agentOwnership.has(message.commandId) && !existing) return { ok: false, error: `Command ID is awaiting a dialog reply: ${message.commandId}`, code: "id-collision" };
        }
        const dialogs = messages.filter((message) => dialogCommands.has(message.command)).map((message) => message.commandId);
        if (!this.canOwnAgent(dialogs)) return { ok: false, error: "Too many unanswered agent dialogs.", code: "capacity" };
        return { ok: true };
    }

    snapshots(tail?: number): ViewMessage<any, string>[] {
        return this.selectedIds(tail).map((id) => cloneMessage(this.messages.get(id)!));
    }

    readable(tail?: number): string[] {
        return this.selectedIds(tail).map((id) => {
            const message = this.messages.get(id)!;
            if (message.command.startsWith("log.")) {
                const data = message.data;
                const text = typeof data === "string" ? data : Array.isArray(data)
                    ? data.map((block) => typeof block === "string" ? block : block?.text ?? "").join("") : "";
                return text;
            }
            return JSON.stringify({ command: message.command, commandId: message.commandId, data: message.data });
        });
    }

    dialogResult(id: string, waitSeconds: number): Promise<{ answered: true; result: unknown } | { answered: false }> {
        const dialog = this.dialogs.get(id);
        if (!dialog) return Promise.resolve({ answered: false });
        if (dialog.answered !== undefined) return Promise.resolve({ answered: true, result: dialog.answered });
        if (waitSeconds <= 0) return Promise.resolve({ answered: false });
        return new Promise((resolve) => {
            const waiter: Waiter = { resolve, timer: setTimeout(() => this.removeWaiter(id, waiter, { answered: false }), waitSeconds * 1000) };
            const set = this.waiters.get(id) ?? new Set<Waiter>();
            set.add(waiter);
            this.waiters.set(id, set);
        });
    }

    private selectedIds(tail?: number): string[] {
        const ids = tail === undefined ? this.order : tail === 0 ? [] : this.order.slice(-tail);
        return ids.filter((id) => this.messages.has(id));
    }

    private settle(id: string, value: DialogAnswer) {
        for (const waiter of this.waiters.get(id) ?? []) this.removeWaiter(id, waiter, value);
    }

    private removeWaiter(id: string, waiter: Waiter, value: DialogAnswer) {
        clearTimeout(waiter.timer);
        this.waiters.get(id)?.delete(waiter);
        if (this.waiters.get(id)?.size === 0) this.waiters.delete(id);
        waiter.resolve(value);
    }

    private clearWaiters() {
        for (const [id, waiters] of this.waiters) for (const waiter of waiters) this.removeWaiter(id, waiter, { answered: false });
    }
}

export const panelMirror = new PanelMirror();
