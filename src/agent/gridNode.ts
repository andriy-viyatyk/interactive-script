import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import type { IAiVisible } from "./aiVisionLoader";
import { resolveWorkspacePath } from "./workspacePath";
import commands from "../../shared/commands";
import { handleWindowGridCommand } from "../utils/common-commands";

function invalid(message: string): never { throw Object.assign(new Error(message), { code: "invalid-input" }); }
function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}
function propagate(error: unknown): never {
    if (error && typeof error === "object" && "code" in error) throw error;
    throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), { code: "grid-error" });
}
function workspaceRelative(filePath: string): string {
    const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(filePath));
    return folder ? path.relative(folder.uri.fsPath, filePath).split(path.sep).join("/") : filePath;
}

export function createGridNode(): IAiVisible & Record<string, unknown> {
    const open = async (file: unknown, ...extra: unknown[]) => {
        try {
            if (extra.length) invalid("open accepts exactly one file path.");
            if (typeof file !== "string" || !file.trim()) invalid("file must be a nonempty path string.");
            const uri = await resolveWorkspacePath(file);
            if (!new Set([".json", ".csv"]).has(path.extname(uri.fsPath).toLowerCase())) invalid("file must have a .json or .csv extension.");
            if (!(await fs.promises.stat(uri.fsPath)).isFile()) throw Object.assign(new Error(`Path is not a regular file: ${file}`), { code: "file-unavailable" });
            await vscode.commands.executeCommand("vscode.openWith", uri, "interactiveScript.gridEditor", { preserveFocus: false });
            return { opened: workspaceRelative(uri.fsPath) };
        } catch (error) { return propagate(error); }
    };

    const show = async (data: unknown, options?: unknown, ...extra: unknown[]) => {
        try {
            if (extra.length) invalid("show accepts data and optional options only.");
            if (!Array.isArray(data) || data.some((row) => !isPlainObject(row))) invalid("data must be an array of plain objects.");
            let title: string | undefined;
            if (options !== undefined) {
                if (!isPlainObject(options)) invalid("options must be a plain object.");
                if (Object.keys(options).some((key) => key !== "title")) invalid("options may contain only title.");
                if (options.title !== undefined && typeof options.title !== "string") invalid("options.title must be a string.");
                title = options.title as string | undefined;
            }
            const uri = await handleWindowGridCommand(commands.window.showGrid({ data, ...(title !== undefined ? { title } : {}) }));
            return { opened: path.posix.basename(uri.path) };
        } catch (error) { return propagate(error); }
    };

    return {
        open,
        show,
        aiVision: {
            kind: "Grid",
            summary: "Open workspace JSON or CSV files in the grid editor, or show data in an untitled grid.",
            overview: "grid.open(file) opens a workspace .json or .csv in the custom grid editor. grid.show(data, options?) opens a new unsaved .grid.json document.",
            help: "open(file) accepts regular workspace files ending in .json or .csv, including .grid.json, .grid.csv and .fg.json. It uses the custom Interactive Script grid editor. show(data, options?) accepts an array of plain objects and an optional {title: string}; the whole serialized call args must fit the adapter's 100,000 UTF-8 byte limit. It opens a new untitled grid document and writes nothing to disk unless the user saves it. Repeated titles receive distinct untitled names.",
            members: [
                { name: "open", kind: "method", summary: "Open a workspace JSON or CSV file in the grid editor.", signature: "open(file)" },
                { name: "show", kind: "method", summary: "Show object rows in a new untitled grid.", signature: "show(data, options?)" },
            ],
        },
    };
}
