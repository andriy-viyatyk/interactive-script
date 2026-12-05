import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";

export class WorkspacePathError extends Error {
    readonly code: string;
    constructor(message: string, code: string) {
        super(message);
        this.name = "WorkspacePathError";
        this.code = code;
    }
}

export async function resolveWorkspacePath(input: string): Promise<vscode.Uri> {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders?.length) throw new WorkspacePathError("No workspace folder is open.", "outside-workspace");
    const candidate = path.resolve(path.isAbsolute(input) ? input : path.join(folders[0].uri.fsPath, input));
    let resolved: string;
    try {
        resolved = await fs.promises.realpath(candidate);
        if (!(await fs.promises.stat(resolved)).isFile()) {
            throw new WorkspacePathError(`Path is not a file: ${input}`, "file-unavailable");
        }
    } catch (error) {
        if (error instanceof WorkspacePathError) throw error;
        throw new WorkspacePathError(`File does not exist or cannot be accessed: ${input}`, "file-unavailable");
    }
    for (const folder of folders) {
        try {
            const root = await fs.promises.realpath(folder.uri.fsPath);
            const relative = path.relative(root, resolved);
            if (relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`))) {
                return vscode.Uri.file(resolved);
            }
        } catch {
            // Ignore inaccessible workspace folders and continue checking the rest.
        }
    }
    throw new WorkspacePathError(`Path is outside the workspace: ${input}`, "outside-workspace");
}
