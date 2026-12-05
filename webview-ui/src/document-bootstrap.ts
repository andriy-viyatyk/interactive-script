import { isGridEditorChangedCommand } from "../../shared_internal/grid-editor-commands";
import viewReady from "../../shared/commands/view-ready";

export function isGraphData(data: any): boolean {
    if (!data || typeof data !== "object") return false;
    if (!Array.isArray(data.nodes) || !Array.isArray(data.links)) return false;
    return (data.nodes.length === 0 || data.nodes.slice(0, 10).every((node: any) => node.id && typeof node.id === "string")) &&
        (data.links.length === 0 || data.links.slice(0, 10).every((link: any) => link.source && typeof link.source === "string" && link.target && typeof link.target === "string"));
}

export function receiveInitialDocument(): Promise<InitialDocument> {
    return new Promise((resolve) => {
        const onMessage = (event: MessageEvent<unknown>) => {
            const message = event.data as { command?: string; data?: { content?: unknown } };
            if (!message || !isGridEditorChangedCommand(message as any) || typeof message.data?.content !== "string") return;
            window.removeEventListener("message", onMessage);
            const content = message.data.content;
            const isCsv = window.appInput?.gridInput?.isCsv === true;
            let graphData: unknown;
            let viewKind: InitialDocument["viewKind"] = "grid";
            if (!isCsv && content.length > 0) {
                try {
                    const parsed: unknown = JSON.parse(content);
                    if (isGraphData(parsed)) {
                        graphData = parsed;
                        viewKind = "graph";
                    }
                } catch {
                    // GridView's parser displays malformed JSON in its error area.
                }
            }
            resolve({ content, graphData, isCsv, viewKind });
        };
        window.addEventListener("message", onMessage);
        window.vscode.postMessage(viewReady());
    });
}
