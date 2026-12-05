import * as vscode from "vscode";
import * as fs from "fs";
import {
    WindowGridCommand,
    WindowTextCommand,
} from "../../shared/commands/window";
import vars from "../vars";
import { uiTextToString } from "../../shared/ViewMessage";
import { FileOpenCommand } from "../../shared/commands/file-open";
import { FileSaveCommand } from "../../shared/commands/file-save";
import { FileOpenFolderCommand } from "../../shared/commands/file-openFolder";
import { FileExistsCommand } from "../../shared/commands/file-exists";

const reservedUntitledGridUris = new Set<string>();

export const handleWindowGridCommand = async (message: WindowGridCommand) => {
    let title = uiTextToString(message.data?.title);
    title = title.replace(/[^\w.-]/g, '_');  // replace potentially invalid characters with underscore
    title = title.replace(/_+/g, '_'); // replace multiple underscore with single
    title = title.replace(/^_+|_+$/g, ''); // trim leading/trailing underscores
    title = title || "data"; 
    const initialContent = JSON.stringify(message.data?.data ?? [], null, 4);
    for (let attempt = 0; attempt < 2; attempt++) {
        const untitledUri = reserveFirstFreeUntitledGridUri(title);
        const uriKey = untitledUri.toString();
        try {
            // A document could have opened after name selection but before this async open completes.
            if (hasOpenDocument(untitledUri)) continue;
            const document = await vscode.workspace.openTextDocument(untitledUri);
            if (hasOtherOpenDocument(untitledUri, document) || document.getText() !== "") continue;

            const edit = new vscode.WorkspaceEdit();
            edit.replace(
                untitledUri,
                new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)),
                initialContent
            );
            if (!(await vscode.workspace.applyEdit(edit))) {
                throw new Error(`Unable to initialize untitled grid ${untitledUri.toString()}`);
            }

            await vscode.commands.executeCommand(
                "vscode.openWith",
                untitledUri,
                "interactiveScript.gridEditor",
                {
                    preview: false,
                    viewColumn: vscode.ViewColumn.One,
                }
            );
            return untitledUri;
        } finally {
            reservedUntitledGridUris.delete(uriKey);
        }
    }
    throw new Error(`Unable to find a free untitled grid name for ${title}`);
};

function reserveFirstFreeUntitledGridUri(title: string): vscode.Uri {
    for (let suffix = 1; ; suffix++) {
        const fileName = `${title}${suffix === 1 ? "" : `-${suffix}`}.grid.json`;
        const candidate = vscode.Uri.parse(`untitled:${fileName}`);
        const key = candidate.toString();
        if (reservedUntitledGridUris.has(key) || hasOpenDocument(candidate)) continue;
        reservedUntitledGridUris.add(key);
        return candidate;
    }
}

function hasOpenDocument(uri: vscode.Uri): boolean {
    const key = uri.toString();
    return vscode.workspace.textDocuments.some(document =>
        document.uri.scheme === "untitled" && document.uri.toString() === key
    );
}

function hasOtherOpenDocument(uri: vscode.Uri, document: vscode.TextDocument): boolean {
    const key = uri.toString();
    return vscode.workspace.textDocuments.some(openDocument =>
        openDocument !== document && openDocument.uri.scheme === "untitled" && openDocument.uri.toString() === key
    );
}

export const handleWindowTextCommand = async (message: WindowTextCommand) => {
    if (vars.extensionContext) {
        const document = await vscode.workspace.openTextDocument({
            content: message.data?.text ?? "",
            language: message.data?.language ?? "plaintext",
        });

        await vscode.window.showTextDocument(document, { preview: true });
    }
};

export const showOpenDialog = async (
    options: vscode.OpenDialogOptions
) => {
    if (vars.extensionContext) {
        const result = await vscode.window.showOpenDialog(options);
        return result;
    }
};

export const saveFileDialog = async (
    options: vscode.SaveDialogOptions
) => {
    if (vars.extensionContext) {
        const result = await vscode.window.showSaveDialog(options);
        return result;
    }
};

export async function handleFileOpenCommand(
    message: FileOpenCommand,
    onReplayMessage: (message: FileOpenCommand) => void
) {
    showOpenDialog({
        openLabel: uiTextToString(message.data?.label),
        filters: message.data?.filters,
        canSelectFiles: true,
        canSelectFolders: false,
        canSelectMany: message.data?.canSelectMany || false,
    }).then((result) => {
        const replayCommand = {
            ...message,
            data: {
                ...message.data,
                result: result?.map(file => file.fsPath) || [],
            }
        }
        onReplayMessage(replayCommand)
    })
}

export async function handleFileOpenFolderCommand(
    message: FileOpenFolderCommand,
    onReplayMessage: (message: FileOpenFolderCommand) => void
) {
    showOpenDialog({
        openLabel: uiTextToString(message.data?.label),
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: message.data?.canSelectMany || false,
        defaultUri: message.data?.result?.[0] ? vscode.Uri.file(message.data.result[0]) : undefined,
    }).then((result) => {
        const replayCommand = {
            ...message,
            data: {
                ...message.data,
                result: result?.map(file => file.fsPath) || [],
            }
        }
        onReplayMessage(replayCommand)
    })
}

export async function handleFileSaveCommand(
    message: FileSaveCommand,
    onReplayMessage: (message: FileSaveCommand) => void
) {
    saveFileDialog({
        saveLabel: uiTextToString(message.data?.label),
        filters: message.data?.filters,
        defaultUri: message.data?.result ? vscode.Uri.file(message.data.result) : undefined,
    }).then((result) => {
        const replayCommand = {
            ...message,
            data: {
                ...message.data,
                result: result?.fsPath || "",
            }
        }
        onReplayMessage(replayCommand)
    })
}

function checkFileSync(filePath: string): boolean {
    try {
        fs.accessSync(filePath, fs.constants.F_OK);
        return true; // File or folder exists
    } catch (e) {
        return false; // File or folder does not exist
    }
}

export function handleFileExistsCommand(
    message: FileExistsCommand,
    onReplayMessage: (message: FileExistsCommand) => void
) {
    const exists = message.data?.path ? checkFileSync(message.data.path) : false;
    const replayCommand = {
        ...message,
        data: {
            path: message.data?.path || "",
            ...message.data,
            exists,
        },
    };
    onReplayMessage(replayCommand);
}
