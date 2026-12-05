import * as vscode from "vscode";
import * as path from "path";
import * as fs from "fs";
import { randomBytes, randomUUID } from "crypto";

import { WebViewInput, WebViewType } from "../../shared/types";
import { Subscription } from "../utils/events";
import { UiText, uiTextToString, ViewMessage } from "../../shared/ViewMessage";
import { isViewReadyCommand } from "../../shared/commands/view-ready";
import { isScriptStartCommand } from "../../shared/commands/script";
import { handleHostCommand } from "../utils/hostCommands";
import { panelMirror } from "../agent/panelMirror";

export interface ViewPanel {
    viewType: string;
    title?: string;
    webview: vscode.Webview;
    visible: boolean;
    onDidDispose: vscode.Event<void>;

    // only for Tool Panel
    dispose?: () => void;

    // only for Page Panel
    reveal?: (viewColumn?: vscode.ViewColumn, preserveFocus?: boolean) => void;
}

export class BaseView {
    context: vscode.ExtensionContext;
    type: WebViewType;
    id: string = randomUUID();
    panel: ViewPanel | undefined;
    isBottomPanel = false;

    onPanel = new Subscription<BaseView>();
    onOutputMessage = new Subscription<ViewMessage<any>>();
    onDispose = new Subscription<void>();
    readonly disposables: vscode.Disposable[] = [];
    disposed = false;
    private ready = false;

    get isReady() { return this.ready; }

    protected onReady: (() => void) | undefined;
    protected ownScriptPath?: string;
    whenReady = new Promise<void>((resolve) => {
        this.onReady = resolve;
    });

    constructor(context: vscode.ExtensionContext, type: WebViewType) {
        this.type = type;
        this.context = context;
        const view = this;
        Promise.resolve().then(() => {
            Views.viewCreated(view);
        });
    }

    messageToOutput(message: ViewMessage<any, string>, owner: "script" | "agent" = "script") {
        if (this.panel && this.isBottomPanel) panelMirror.posted(message, owner);
        this.panel?.webview.postMessage(message);
    }

    async handleMessage(message: ViewMessage<any>) {
        if (message?.command) {
            if (isViewReadyCommand(message)) {
                this.ready = true;
                this.onReady?.();
                this.onReady = undefined;
                return;
            }

            if (isScriptStartCommand(message)) {
                if (this.ownScriptPath && message.data === this.ownScriptPath) {
                    // Lazy require: CodeRunner imports this module (cycle); module Node16 keeps import() as real ESM.
                    const codeRunner = (
                        require("../code-runner/CodeRunner") as typeof import("../code-runner/CodeRunner")
                    ).default;
                    codeRunner.runProcessWithView(this.ownScriptPath, this);
                } else {
                    console.warn("Ignored script.start from a webview without a matching separate output file", message.data);
                }
                return;
            }

            if (this.isBottomPanel && panelMirror.receiveDialogReply(message)) return;

            if (handleHostCommand(message, (response) => this.messageToOutput(response))) return;

            this.onOutputMessage.send(message);
        }
    }

    protected resetLifecycle() {
        this.disposed = false;
        this.ready = false;
        this.ownScriptPath = undefined;
        this.whenReady = new Promise<void>((resolve) => {
            this.onReady = resolve;
        });
    }

    protected panelCreated() {
        const subscriptions: vscode.Disposable[] = [];
        const panel = this.panel;
        const messageSubscription = panel?.webview.onDidReceiveMessage((message) => {
            if (this.panel === panel) void this.handleMessage(message);
        });
        if (messageSubscription) {
            subscriptions.push(messageSubscription);
        }

        const disposeSubscription = panel?.onDidDispose(() => {
            subscriptions.forEach((s) => s.dispose());
            subscriptions.splice(0);
            if (this.panel === panel) this.dispose();
        });
        if (disposeSubscription) {
            subscriptions.push(disposeSubscription);
        }

        this.onPanel.send(this);
    }

    protected createPanel(
        title: UiText,
        iconPath: vscode.Uri,
        webViewInput: WebViewInput,
        column: vscode.ViewColumn
    ) {
        const panel = vscode.window.createWebviewPanel(
            "interactiveScript",
            uiTextToString(title),
            column,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [
                    vscode.Uri.file(
                        path.join(this.context.extensionUri.fsPath, "media")
                    ),
                ],
            }
        );
        this.panel = panel;
        panel.iconPath = iconPath;
        this.createPanelHtml(panel, webViewInput);

        this.panelCreated();
        return panel;
    }

    protected createPanelHtml(
        panel: ViewPanel,
        webViewInput: WebViewInput
    ) {
        const metadata: WebViewInput = {
            viewType: webViewInput.viewType,
            gridInput: webViewInput.gridInput ? {
                isCsv: webViewInput.gridInput.isCsv,
                gridColumns: webViewInput.gridInput.gridColumns,
                gridTitle: webViewInput.gridInput.gridTitle,
            } : undefined,
            outputInput: webViewInput.outputInput ? {
                withHeader: webViewInput.outputInput.withHeader,
                title: webViewInput.outputInput.title,
                filePath: webViewInput.outputInput.filePath,
            } : undefined,
            graphInput: webViewInput.graphInput ? {
                graphTitle: webViewInput.graphInput.graphTitle,
            } : undefined,
        };
        const jsonStr = JSON.stringify(metadata).replace(/</g, "\\u003c");
        const nonce = randomBytes(16).toString("base64");
        const policy = `default-src 'none'; img-src ${panel.webview.cspSource} data:; font-src ${panel.webview.cspSource} data:; script-src 'nonce-${nonce}' ${panel.webview.cspSource}; style-src ${panel.webview.cspSource} 'unsafe-inline';`;

        // Path to the manifest.json
        const manifestPath = path.join(
            this.context.extensionUri.fsPath,
            "media",
            ".vite",
            "manifest.json"
        );

        // Read the manifest file
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));

        const mediaBaseUri = panel.webview.asWebviewUri(
            vscode.Uri.file(
                path.join(this.context.extensionUri.fsPath, "media")
            )
        );
        const scriptFileName = manifest["index.html"].file;
        const styleFileName = manifest["index.html"].css[0];

        panel.webview.html = `
            <!DOCTYPE html>
            <html lang="en">
            <head>
              <meta charset="UTF-8">
              <meta name="viewport" content="width=device-width, initial-scale=1.0">
              <meta http-equiv="Content-Security-Policy" content="${policy}">
              <title>JSON Grid</title>
              <base href="${mediaBaseUri.toString()}/">
              <link href="${styleFileName}" rel="stylesheet">
              <script nonce="${nonce}">
                window.appInput = ${jsonStr};
              </script>
            </head>
            <body>
              <div id="root"></div>
              <script nonce="${nonce}" type="module" src="${scriptFileName}"></script>
            </body>
            </html>
          `;
    }

    private dispose() {
        if (this.disposed) return;

        this.disposables.forEach(d => d.dispose());
        this.disposables.splice(0);
        this.disposed = true;
        this.ready = false;
        if (this.isBottomPanel) panelMirror.reset();
        this.onDispose.send();
    }
}

export class Views {
    static views: Map<string, BaseView> = new Map<string, BaseView>();
    static output: BaseView | undefined = undefined;
    private static readonly disposeSubscriptions = new WeakMap<BaseView, { unsubscribe: () => void }>();

    static viewCreated(view?: BaseView) {
        if (!view) {
            return;
        }

        if (view.panel) {
            this.onPanel(view);
        } else {
            view.onPanel.subscribe(this.onPanel.bind(this));
        }
    }

    private static onPanel(view?: BaseView) {
        if (!view) {
            return;
        }
        this.setupView(view);
        this.views.set(view.id, view);
        if (view.isBottomPanel) this.output = view;
    }

    private static setupView(view: BaseView) {
        if (this.disposeSubscriptions.has(view)) return;
        const subscription = view.onDispose.subscribe(() => {
            this.views.delete(view.id);
            if (view === this.output) {
                this.output = undefined;
            }
        });
        this.disposeSubscriptions.set(view, subscription);
    }
}
