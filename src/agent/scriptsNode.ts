import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import type { IAiVisible } from "./aiVisionLoader";
import { resolveWorkspacePath } from "./workspacePath";
import codeRunner from "../code-runner/CodeRunner";

const SCRIPT_EXTENSIONS = new Set([".js", ".ts", ".py", ".ps1"]);

function invalid(message: string): never { throw Object.assign(new Error(message), { code: "invalid-input" }); }
function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}
function propagate(error: unknown): never {
    if (error && typeof error === "object" && "code" in error) throw error;
    throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), { code: "script-error" });
}

export function createScriptsNode(): IAiVisible & Record<string, unknown> {
    const run = async (file: unknown, options?: unknown, ...extra: unknown[]) => {
        try {
            if (extra.length) invalid("run accepts file and optional options only.");
            if (typeof file !== "string" || !file.trim()) invalid("file must be a nonempty path string.");
            let separate = false;
            if (options !== undefined) {
                if (!isPlainObject(options)) invalid("options must be a plain object.");
                if (Object.keys(options).some((key) => key !== "separate")) invalid("options may contain only separate.");
                if (options.separate !== undefined && typeof options.separate !== "boolean") invalid("options.separate must be a boolean.");
                separate = options.separate === true;
            }
            const uri = await resolveWorkspacePath(file);
            if (!SCRIPT_EXTENSIONS.has(path.extname(uri.fsPath).toLowerCase())) invalid("file must have a .js, .ts, .py or .ps1 extension.");
            const stat = await fs.promises.stat(uri.fsPath);
            if (!stat.isFile()) throw Object.assign(new Error(`Path is not a regular file: ${file}`), { code: "file-unavailable" });
            const canonical = await fs.promises.realpath(uri.fsPath);
            let unsavedChanges = false;
            for (const document of vscode.workspace.textDocuments) {
                if (document.isUntitled || document.uri.scheme !== "file" || !document.isDirty) continue;
                try {
                    if (await fs.promises.realpath(document.uri.fsPath) === canonical) { unsavedChanges = true; break; }
                } catch { /* an unavailable open document cannot identify this file */ }
            }
            const outcome = await codeRunner.runAgent(uri.fsPath, separate);
            if (!outcome.started) throw Object.assign(new Error(outcome.error), { code: outcome.code });
            return { started: true, file: outcome.file, panel: outcome.panel, ...(unsavedChanges ? { unsavedChanges: true as const } : {}) };
        } catch (error) { return propagate(error); }
    };

    const stop = async (file?: unknown, ...extra: unknown[]) => {
        try {
            if (extra.length) invalid("stop accepts at most one file path.");
            if (file === undefined) return { stopped: codeRunner.stopAgent() };
            if (typeof file !== "string" || !file.trim()) invalid("file must be a nonempty path string when provided.");
            const uri = await resolveWorkspacePath(file);
            if (!SCRIPT_EXTENSIONS.has(path.extname(uri.fsPath).toLowerCase())) invalid("file must have a .js, .ts, .py or .ps1 extension.");
            return { stopped: await codeRunner.stopFile(uri.fsPath) };
        } catch (error) { return propagate(error); }
    };

    return {
        run,
        stop,
        get list() { return codeRunner.listRunning(); },
        aiVision: {
            kind: "Scripts",
            summary: "Run and stop workspace scripts and inspect running scripts.",
            overview: "Run only .js, .ts, .py and .ps1 files inside the workspace; no command-line arguments are passed.",
            help: "run(file, options?) resolves and validates a workspace file, then runs its saved contents through the same language launcher as the Run button. options may contain only separate: boolean. An open dirty document is never saved; the saved file runs and the result says unsavedChanges: true. list is a side-effect-free snapshot of launched live processes: file, panel, startedBy and spawn time since. stop() stops the bottom-panel process; stop(file) stops every matching separate panel and never the bottom process. Files must resolve inside a workspace folder, including after symlinks are resolved.",
            members: [
                { name: "run", kind: "method", summary: "Run a saved workspace script.", signature: "run(file, options?)" },
                { name: "stop", kind: "method", summary: "Stop the bottom script or matching separate panels.", signature: "stop(file?)" },
                { name: "list", kind: "property", summary: "Snapshot of launched live scripts." },
            ],
        },
    };
}
