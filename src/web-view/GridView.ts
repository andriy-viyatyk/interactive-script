import * as vscode from "vscode";
import * as path from "path";

import { BaseView } from "./BaseView";
import { WebViewInput } from "../../shared/types";
import { gridEditorChangedCommand, GridEditorSaveAsData, isGridEditorChangedCommand, isGridEditorCommand, isGridEditorSaveAsCommand } from "../../shared_internal/grid-editor-commands";
import { ViewMessage } from "../../shared/ViewMessage";
import { isViewReadyCommand } from "../../shared/commands/view-ready";
import { checkEditorAssociations } from "../utils/utils";

export class GridView extends BaseView implements vscode.CustomTextEditorProvider {
    private document: vscode.TextDocument | undefined;
    private isCsv = false;
    private lastWebviewText: string | undefined;
    private documentUpdateQueue: Promise<void> = Promise.resolve();
    private latestDocumentUpdate = 0;

    public async resolveCustomTextEditor(
        document: vscode.TextDocument,
        webviewPanel: vscode.WebviewPanel,
        token: vscode.CancellationToken
    ): Promise<void> {
        this.document = document;
        const fileExtension = path.extname(document.uri.fsPath).toLowerCase();
        this.isCsv = fileExtension === ".csv";
        this.type = this.isCsv ? "grid" : "json";

        this.panel = webviewPanel;
        this.panel.webview.options = {
            enableScripts: true,
            localResourceRoots: [vscode.Uri.file(path.join(this.context.extensionUri.fsPath, "media"))],
        };

        this.lastWebviewText = document.getText();

        const webViewInput: WebViewInput = {
            viewType: this.type,
            gridInput: {
                isCsv: this.isCsv,
                gridColumns: undefined,
                gridTitle: path.basename(document.fileName),
            },
        }
        this.createPanelHtml(this.panel, webViewInput);

        this.panelCreated();

        const changeSubscription = vscode.workspace.onDidChangeTextDocument((e) => {
            if (e.document.uri.toString() === this.document?.uri.toString() && e.contentChanges.length > 0) {
                this.documentChanged(e.document);
            }
        });
        this.disposables.push(changeSubscription);

        if (!this.isCsv) {
            checkEditorAssociations();
        }
    }

    override async handleMessage(message: ViewMessage<any, string>) {
        if (isViewReadyCommand(message as ViewMessage<undefined, any>)) {
            await super.handleMessage(message as ViewMessage<undefined, any>);
            if (this.document) {
                const content = this.document.getText();
                this.lastWebviewText = content;
                this.messageToOutput(gridEditorChangedCommand({ content }));
            }
            return;
        }
        if (isGridEditorCommand(message)) {

            if (isGridEditorChangedCommand(message) && message.data) {
                this.updateDocumentContent(message.data.content ?? "");
            } else if (isGridEditorSaveAsCommand(message) && message.data) {
                this.saveAs(message.data);
            }

            return;
        }

        await super.handleMessage(message as ViewMessage<any>);
    }

    private documentChanged(document: vscode.TextDocument) {
        const content = document.getText();
        // The webview writes LF text; a CRLF document stores it with CRLF line ends. That is the grid's own edit,
        // not an outside change, and echoing it would make the grid re-parse and drop its focus after every edit.
        if (content === this.lastWebviewText || sameIgnoringLineEnds(content, this.lastWebviewText)) return;
        this.lastWebviewText = content;
        this.messageToOutput(gridEditorChangedCommand({ content }));
    }

    private updateDocumentContent(newContent: string) {
        if (!this.document) {
            return;
        }

        const updateId = ++this.latestDocumentUpdate;
        this.documentUpdateQueue = this.documentUpdateQueue.then(async () => {
            const document = this.document;
            if (!document) return;

            const oldText = document.getText();
            this.lastWebviewText = newContent;
            if (oldText === newContent) return;

            const edit = new vscode.WorkspaceEdit();
            edit.replace(
                document.uri,
                new vscode.Range(document.positionAt(0), document.positionAt(oldText.length)),
                newContent
            );

            let applied = false;
            try {
                applied = await vscode.workspace.applyEdit(edit);
            } catch (error) {
                console.error("Error updating grid document:", error);
            }
            if (!applied && updateId === this.latestDocumentUpdate && this.lastWebviewText === newContent) {
                // The edit did not land: show the grid what the document really holds.
                this.lastWebviewText = document.getText();
                this.messageToOutput(gridEditorChangedCommand({ content: this.lastWebviewText }));
            }
        });
    }

    private async saveAs(data: GridEditorSaveAsData) {
        const { content, format } = data;
        const filters: { [name: string]: string[]; } = format === "json"
            ? { "JSON Files": ["json"] }
            : { "CSV Files": ["csv"] };

        let defaultUri = this.document ? this.document.uri : undefined;
        if (defaultUri) {
            const ext = format === "json" ? ".json" : ".csv";
            const baseName = path.basename(defaultUri.fsPath, path.extname(defaultUri.fsPath));
            const newPath = path.join(path.dirname(defaultUri.fsPath), `${baseName}${ext}`);
            defaultUri = vscode.Uri.file(newPath);
        }

        const uri = await vscode.window.showSaveDialog({
            filters,
            defaultUri,
            saveLabel: "Save As",
        });

        if (!uri) {
            return;
        }

        const writeData = Buffer.from(content, "utf8");
        await vscode.workspace.fs.writeFile(uri, writeData);
        vscode.window.showInformationMessage(`File saved as ${uri.fsPath}`);
    }
}

function sameIgnoringLineEnds(left: string, right: string | undefined): boolean {
    if (right === undefined || !left.includes("\r") && !right.includes("\r")) return false;
    return left.replace(/\r\n/g, "\n") === right.replace(/\r\n/g, "\n");
}
