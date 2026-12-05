import commands from "../../../../shared/commands";
import { isGridEditorCommand } from "../../../../shared_internal/grid-editor-commands";
import type { ViewMessage } from "../../../../shared/ViewMessage";
import { responseHandler } from "./responseHandler";
import { createKitIconButton } from "../../ui/button";
import { h } from "../../ui/dom";
import { svgIcons } from "../../ui/icons";
import { OutputListView } from "./OutputListView";
import { OutputModel } from "./OutputModel";
import { hasEntryFactory } from "./entry-factories";
import "./output.css";

export class OutputView {
    private readonly model = new OutputModel();
    private readonly root = h("main", { "data-script-ui": "output", className: "output-view" });
    private readonly listHost = h("div", { className: "output-list-host" });
    private readonly list: OutputListView;
    private readonly unsubscribeModel: () => void;
    private runControl?: ReturnType<typeof createKitIconButton>;
    private clearControl?: ReturnType<typeof createKitIconButton>;
    private runButton?: HTMLButtonElement;
    private disposed = false;
    private readonly onMessage = (event: MessageEvent<unknown>) => this.receive(event.data as ViewMessage);
    private readonly onPageHide = () => this.dispose();

    constructor(private readonly container: HTMLElement) {
        const outputInput = window.appInput?.outputInput;
        if (outputInput?.withHeader) {
            const header = h("header", { "data-output-header": "", "data-file-path": outputInput.filePath ?? "" },
                h("span", { className: "output-header-title", title: outputInput.filePath ?? "" }, outputInput.title ?? ""),
                h("div", { className: "output-header-space" }));
            this.runControl = createKitIconButton(svgIcons.ARightIcon, () => this.toggleRunning(), { title: "Run" });
            this.clearControl = createKitIconButton(svgIcons.ClearConsoleIcon, () => this.model.clear(), { title: "Clear Console" });
            this.runButton = this.runControl.root as HTMLButtonElement;
            this.runButton.dataset.outputAction = "run-stop";
            this.runButton.dataset.running = "false";
            this.clearControl.root.dataset.outputAction = "clear";
            header.append(this.runControl.mount(), this.clearControl.mount());
            this.root.append(header);
        }
        this.root.append(this.listHost);
        this.container.replaceChildren(this.root);
        this.list = new OutputListView(this.listHost, this.model, (message) => ({
            sendReply: (reply) => window.vscode.postMessage(reply),
            replayMessage: (reply) => this.replay(reply),
            updateEntry: (next) => this.model.updateMessage(next),
            getState: <T>(key: string, initial: T) => this.model.getState(message.commandId, key, initial),
            setState: <T>(key: string, value: T) => this.model.setState(message.commandId, key, value),
            rowHeightChanged: () => this.list?.measureEntry(message),
        }));
        window.addEventListener("message", this.onMessage);
        window.vscode.postMessage(commands.viewReady());
        this.unsubscribeModel = this.model.subscribe((change) => {
            if (change.type === "running" && this.runButton) {
                this.runButton.dataset.running = String(change.running);
                const title = change.running ? "Stop" : "Run";
                this.runButton.innerHTML = change.running ? svgIcons.StopIcon : svgIcons.ARightIcon;
                this.runControl?.update({ title });
            }
        });
        window.addEventListener("pagehide", this.onPageHide, { once: true });
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        window.removeEventListener("message", this.onMessage);
        window.removeEventListener("pagehide", this.onPageHide);
        this.unsubscribeModel();
        this.list.dispose();
        this.runControl?.dispose();
        this.clearControl?.dispose();
        this.container.replaceChildren();
    }

    private receive(message: ViewMessage): void {
        if (!message?.command || isGridEditorCommand(message)) return;
        if (responseHandler.handleResponse(message)) return;
        switch (message.command) {
            case "ping": this.replay(message); return;
            case "clear": this.model.clear(); return;
            case "script.start": this.model.setRunning(true); return;
            case "script.stop": this.model.setRunning(false); return;
            default:
                if (hasEntryFactory(message.command)) this.model.append(message);
                else console.debug("Ignoring unknown Script UI command", message.command);
        }
    }

    private replay(message: ViewMessage): void {
        if (!window.vscode) {
            this.model.append({ command: "log.error", commandId: crypto.randomUUID(), data: "Replay message failed: no vscode object" });
            return;
        }
        window.vscode.postMessage({ ...message, isResponse: true });
    }

    private toggleRunning(): void {
        if (this.model.isRunning) {
            window.vscode.postMessage(commands.script.stop());
            return;
        }
        const filePath = window.appInput?.outputInput?.filePath;
        if (!filePath) return;
        window.vscode.postMessage(commands.script.start(filePath));
        this.model.setRunning(true);
    }
}

export function mountOutputView(root: HTMLElement): void {
    const view = new OutputView(root);
    root.addEventListener("output-view-dispose", () => view.dispose(), { once: true });
}
