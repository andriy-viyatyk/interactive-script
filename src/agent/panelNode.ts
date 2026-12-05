import * as vscode from "vscode";
import type { ViewMessage } from "../../shared/ViewMessage";
import type { IAiVisible } from "./aiVisionLoader";
import { normalizePanelEntries } from "./panelEntries";
import { panelMirror } from "./panelMirror";
import { ensureOutputViewReady } from "../web-view/outputViewReady";
import { Views } from "../web-view/BaseView";
import commands from "../../shared/commands";
import { writeOutput, clearOutput } from "../utils/output-channel";

function failure(error: unknown): never {
    if (error && typeof error === "object" && "code" in error) throw error;
    const wrapped = new Error(error instanceof Error ? error.message : String(error)) as Error & { code: string };
    wrapped.code = "panel-error";
    throw wrapped;
}

function tailValue(value: unknown): number | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
        const error = new Error("tail must be a nonnegative integer.") as Error & { code: string };
        error.code = "invalid-input";
        throw error;
    }
    return Math.min(value, 2_000);
}

export function createPanelNode(): IAiVisible {
    const value = {
        async show() {
            try {
                await vscode.commands.executeCommand("interactiveScript.bottomPanel.focus");
                await ensureOutputViewReady(false);
                return { open: true };
            } catch (error) { return failure(error); }
        },
        async push(entries: unknown) {
            let messages: ViewMessage<any, string>[];
            try {
                messages = normalizePanelEntries(entries);
                const prepared = panelMirror.prepareAgent(messages);
                if (!prepared.ok) throw Object.assign(new Error(prepared.error), { code: prepared.code });
                const view = await ensureOutputViewReady(true);
                const currentPreparation = panelMirror.prepareAgent(messages);
                if (!currentPreparation.ok) throw Object.assign(new Error(currentPreparation.error), { code: currentPreparation.code });
                const entryIds: string[] = [];
                const dialogIds: string[] = [];
                for (const message of messages) {
                    if (message.command === "output") writeOutput(message.data ?? "");
                    else if (message.command === "output.clear") clearOutput();
                    else {
                        view.messageToOutput(message, "agent");
                    }
                    entryIds.push(message.commandId);
                    if (message.command.startsWith("input.") || message.command.startsWith("inline.")) dialogIds.push(message.commandId);
                }
                // A dialog waits for the user's click, so bring a hidden panel into view.
                if (dialogIds.length > 0 && !view.panel?.visible) {
                    await vscode.commands.executeCommand("interactiveScript.bottomPanel.focus");
                }
                return { entryIds, dialogIds };
            } catch (error) { return failure(error); }
        },
        clear() {
            panelMirror.clearEntries();
            const view = Views.output;
            if (view && !view.disposed && view.panel && view.isReady) view.messageToOutput(commands.clear());
            return { cleared: true };
        },
        read(tail?: unknown) {
            return panelMirror.readable(tailValue(tail)).join("\n");
        },
        entries(tail?: unknown) {
            return panelMirror.snapshots(tailValue(tail));
        },
        dialogResult(id: unknown, waitSeconds: unknown = 0) {
            if (typeof id !== "string" || !id.trim() || typeof waitSeconds !== "number" || !Number.isFinite(waitSeconds) || waitSeconds < 0) {
                const error = new Error("dialogResult expects a nonempty id and finite nonnegative waitSeconds.") as Error & { code: string };
                error.code = "invalid-input";
                throw error;
            }
            return panelMirror.dialogResult(id, Math.min(waitSeconds, 25));
        },
    };
    return {
        ...value,
        get state() {
            const view = Views.output;
            const open = Boolean(view && !view.disposed && view.panel);
            return { open, visible: open ? Boolean(view?.panel?.visible) : false, runningScriptFile: panelMirror.runningScriptFile, openDialogs: panelMirror.openDialogs, entryCount: panelMirror.entryCount };
        },
        aiVision: {
            kind: "Panel",
            summary: "The Script UI output panel.",
            overview: "Show the panel, push display or dialog entries, and read panel state and results.",
            help: "Use show() to focus the panel. Use push(entries) to add log or dialog messages. Dialogs require a user click; retrieve their answer with dialogResult(id). Use read() or entries() to inspect retained output, and clear() to remove it.",
            members: [
                { name: "show", kind: "method", summary: "Focus and open Script UI.", signature: "show()" },
                { name: "push", kind: "method", summary: "Push display and dialog entries.", signature: "push(entries)" },
                { name: "clear", kind: "method", summary: "Clear panel entries and dialog results.", signature: "clear()" },
                { name: "read", kind: "method", summary: "Read retained entries as text.", signature: "read(tail?)" },
                { name: "entries", kind: "method", summary: "Read retained message snapshots.", signature: "entries(tail?)" },
                { name: "dialogResult", kind: "method", summary: "Read a dialog answer, optionally waiting.", signature: "dialogResult(id, waitSeconds = 0)" },
                { name: "state", kind: "property", summary: "Current panel and script state." },
            ],
        },
    };
}
