import * as vscode from "vscode";
import { PythonPathSource } from "../types";

export interface PythonCommand {
    executable: string;
    prefix: string[];
}

function validCommand(value: unknown): value is string[] {
    return Array.isArray(value) && value.length > 0 && value.every((part) => typeof part === "string" && part.length > 0);
}

export async function getPythonPath(scriptUri: vscode.Uri): Promise<PythonCommand> {
    const config = vscode.workspace.getConfiguration("interactiveScript", scriptUri);
    const pythonPathSource = config.get<PythonPathSource>("pythonPathSource", "extension");
    const manualPythonPath = config.get<string>("manualPythonPath", "python");
    const manualPath = manualPythonPath || "python";

    if (pythonPathSource === "manual") {
        return { executable: manualPath, prefix: [] };
    }

    try {
        const pythonExtension = vscode.extensions.getExtension<any>("ms-python.python");
        if (!pythonExtension) return { executable: manualPath, prefix: [] };
        if (!pythonExtension.isActive) await pythonExtension.activate();
        const api = pythonExtension.exports;
        const activePath = await api?.environments?.getActiveEnvironmentPath?.(scriptUri);
        if (activePath) {
            const resolved = await api.environments.resolveEnvironment?.(activePath);
            const executable = resolved?.executable?.uri?.fsPath || resolved?.executable?.path;
            if (typeof executable === "string" && executable.length) return { executable, prefix: [] };
        }
    } catch (error) { console.error("Error resolving Python environment:", error); }

    try {
        const api = vscode.extensions.getExtension<any>("ms-python.python")?.exports;
        const execCommand = api?.settings?.getExecutionDetails?.(scriptUri)?.execCommand;
        if (validCommand(execCommand)) return { executable: execCommand[0], prefix: execCommand.slice(1) };
    } catch (error) { console.error("Error getting Python execution details:", error); }
    return { executable: manualPath, prefix: [] };
}
