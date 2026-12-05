import * as vscode from "vscode";
import codeRunner from "./CodeRunner";

export function activateCodeRunner(context: vscode.ExtensionContext) {
    const getActiveScriptFile = () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showErrorMessage("No active editor.");
            return;
        }

        const document = editor.document;
        const filePath = document.uri.fsPath;
        if (!(filePath.endsWith(".ts") || filePath.endsWith(".js") || filePath.endsWith(".py") || filePath.endsWith(".ps1"))) {
            vscode.window.showErrorMessage(
                "Active file is not a TypeScript, JavaScript, Python or PowerShell file."
            );
            return;
        }

        return { filePath, document };
    }

    const runTsFileDisposable = vscode.commands.registerCommand(
        "interactiveScript.runScript",
        () => {
            const activeScript = getActiveScriptFile();
            if (activeScript) {
                codeRunner.runFile(activeScript.filePath, activeScript.document);
            }
        }
    );

    const runTsFileSeparateDisposable = vscode.commands.registerCommand(
        "interactiveScript.runScriptSeparate",
        () => {
            const activeScript = getActiveScriptFile();
            if (activeScript) {
                codeRunner.runFile(activeScript.filePath, activeScript.document, true);
            }
        }
    );

    const stopTsFileDisposable = vscode.commands.registerCommand(
        "interactiveScript.stopScript",
        () => {
            codeRunner.stop();
        }
    );

    const clearConsoleDisposable = vscode.commands.registerCommand(
        "interactiveScript.clearConsole",
        () => {
            codeRunner.clear();
        }
    );

    context.subscriptions.push(runTsFileDisposable);
    context.subscriptions.push(runTsFileSeparateDisposable);
    context.subscriptions.push(stopTsFileDisposable);
    context.subscriptions.push(clearConsoleDisposable);
}
