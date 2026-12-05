import { isGridEditorChangedCommand } from "../../shared_internal/grid-editor-commands";
import viewReady from "../../shared/commands/view-ready";

export function receiveInitialDocument(): Promise<InitialDocument> {
    return new Promise((resolve) => {
        const onMessage = (event: MessageEvent<unknown>) => {
            const message = event.data as { command?: string; data?: { content?: unknown } };
            if (!message || !isGridEditorChangedCommand(message as any) || typeof message.data?.content !== "string") return;
            window.removeEventListener("message", onMessage);
            const content = message.data.content;
            const isCsv = window.appInput?.gridInput?.isCsv === true;
            resolve({ content, isCsv });
        };
        window.addEventListener("message", onMessage);
        window.vscode.postMessage(viewReady());
    });
}
