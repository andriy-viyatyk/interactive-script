import * as vscode from "vscode";
import { createAgentTree } from "./agentTree";
import { createCallAdapter } from "./callAdapter";

export function activateAgent(context: vscode.ExtensionContext) {
    const adapter = createCallAdapter({
        root: createAgentTree(),
        isEnabled: () => vscode.workspace.getConfiguration("interactiveScript").get<boolean>("agentAccess", true),
        isTrusted: () => vscode.workspace.isTrusted,
    });
    context.subscriptions.push(vscode.commands.registerCommand("interactiveScript.call", (...args: unknown[]) => adapter(...args)));
}
