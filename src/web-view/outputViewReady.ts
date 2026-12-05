import * as vscode from "vscode";
import { BaseView, Views } from "./BaseView";

const READY_TIMEOUT_MS = 10_000;

export async function ensureOutputViewReady(focus = true): Promise<BaseView> {
    const initial = Views.output;
    if (focus && (!initial || initial.disposed || !initial.panel)) {
        try {
            await vscode.commands.executeCommand("interactiveScript.bottomPanel.focus");
        } catch (cause) {
            const error = new Error(`Could not open Script UI: ${cause instanceof Error ? cause.message : String(cause)}`) as Error & { code: string };
            error.code = "focus-failed";
            throw error;
        }
    }
    const deadline = Date.now() + READY_TIMEOUT_MS;
    while (Date.now() < deadline) {
        const view = Views.output;
        if (view && !view.disposed && view.panel) {
            const ready = await Promise.race([
                view.whenReady.then(() => true),
                new Promise<false>((resolve) => setTimeout(() => resolve(false), Math.min(50, deadline - Date.now()))),
            ]);
            if (ready && Views.output === view && !view.disposed && view.panel) return view;
        } else {
            await new Promise((resolve) => setTimeout(resolve, Math.min(50, deadline - Date.now())));
        }
    }
    const error = new Error("Script UI did not become ready within 10 seconds.") as Error & { code: string };
    error.code = "view-not-ready";
    throw error;
}
