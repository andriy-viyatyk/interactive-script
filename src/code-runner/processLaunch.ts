import * as cp from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { getPythonPath } from "../utils/python-utils";
import { WorkingDirectoryType } from "../types";

export interface ProcessSpec {
    executable: string;
    args: string[];
    env: NodeJS.ProcessEnv;
    cwd: string;
    displayCommand: string;
    spawnOptions?: Pick<cp.SpawnOptions, "windowsVerbatimArguments">;
}

export type ProcessLaunchResult = { ok: true; spec: ProcessSpec } | { ok: false; message: string };

const WINDOWS_PATHEXT = [".COM", ".EXE", ".BAT", ".CMD"];
const VERSION_PROBE_TIMEOUT_MS = 1500;
const versionProbes = new Map<string, Promise<boolean>>();

type BatchResult = { executable: string; args: string[]; spawnOptions?: Pick<cp.SpawnOptions, "windowsVerbatimArguments"> };

function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
    const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
    return key ? env[key] : undefined;
}

function isWindows(): boolean { return process.platform === "win32"; }
function isBatch(file: string): boolean { return isWindows() && /\.(cmd|bat)$/i.test(file); }
function isPathLike(value: string): boolean { return path.isAbsolute(value) || value.includes("/") || value.includes("\\"); }

async function isExecutableFile(file: string): Promise<boolean> {
    try {
        const stat = await fs.promises.stat(file);
        if (!stat.isFile()) return false;
        if (isWindows()) return true;
        await fs.promises.access(file, fs.constants.X_OK);
        return true;
    } catch { return false; }
}

async function resolveOnPath(command: string, env: NodeJS.ProcessEnv, cwd: string): Promise<string | undefined> {
    const target = isPathLike(command) ? path.resolve(cwd, command) : undefined;
    const dirs = target ? [path.dirname(target)] : (envValue(env, "PATH") || "").split(path.delimiter).filter(Boolean);
    const base = target ? path.basename(target) : command;
    const hasExtension = Boolean(path.extname(base));
    const extensions = isWindows() ? (envValue(env, "PATHEXT") || WINDOWS_PATHEXT.join(path.delimiter)).split(path.delimiter) : [""];
    const candidates = hasExtension ? [base] : extensions.map((extension) => base + extension);
    for (const dir of dirs) {
        for (const candidate of candidates) {
            const fullPath = path.resolve(dir, candidate);
            if (await isExecutableFile(fullPath)) return fullPath;
        }
    }
    return undefined;
}

function humanQuote(value: string): string {
    // Display only: never used to build a command line.
    return /[\s"']/u.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
}

function display(executable: string, args: string[]): string {
    return [executable, ...args].map(humanQuote).join(" ");
}

function safeBatchToken(value: string): boolean {
    return !/[\x00-\x1f%!"&|<>^()]/u.test(value) && !/\\+$/u.test(value);
}

function quoteWindowsArg(value: string): string {
    if (!value) return '""';
    if (!/[\s"]/.test(value)) return value;
    return `"${value.replace(/(\\*)"/g, "$1$1\\\"").replace(/(\\+)$/, "$1$1")}"`;
}

async function buildBatchWrapper(batchPath: string, args: string[], env: NodeJS.ProcessEnv): Promise<BatchResult | string> {
    const commandInterpreter = envValue(env, "ComSpec") || path.join(envValue(env, "SystemRoot") || "C:\\Windows", "System32", "cmd.exe");
    if (!await isExecutableFile(commandInterpreter)) return "Windows could not find cmd.exe to launch this command.";
    const forwarded = [batchPath, ...args];
    if (forwarded.some((part) => !safeBatchToken(part))) {
        return "This Windows .cmd/.bat runtime cannot safely receive this script path or argument. Remove %, !, quotes, control characters, cmd metacharacters (& | < > ^ ( )) and trailing backslashes from the path and configured arguments, or install a resolvable ts-node package / use a compatible Node.js runtime.";
    }
    const command = forwarded.map(quoteWindowsArg).join(" ");
    return { executable: commandInterpreter, args: ["/d", "/s", "/v:off", "/c", `"${command}"`], spawnOptions: { windowsVerbatimArguments: true } };
}

async function resolveBatch(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<BatchResult | string> {
    if (!isBatch(command)) return { executable: command, args };
    return buildBatchWrapper(command, args, env);
}

async function probeNodeVersion(nodePath: string, env: NodeJS.ProcessEnv): Promise<boolean> {
    const key = `${nodePath}\0${envValue(env, "PATH") || ""}`;
    let probe = versionProbes.get(key);
    if (!probe) {
        probe = new Promise<boolean>((resolve) => {
            let child: cp.ChildProcess | undefined;
            let output = "";
            let settled = false;
            const finish = (result: boolean) => { if (!settled) { settled = true; clearTimeout(timer); resolve(result); } };
            const timer = setTimeout(() => { child?.kill(); finish(false); }, VERSION_PROBE_TIMEOUT_MS);
            try {
                child = cp.spawn(nodePath, ["--version"], { env, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
                child.stdout?.on("data", (data: Buffer) => { output += data.toString(); });
                child.on("error", () => finish(false));
                child.on("close", (code) => {
                    const match = /^v(\d+)\.(\d+)\.(\d+)[\r\n]*$/.exec(output.trim());
                    if (code !== 0 || !match) return finish(false);
                    const major = Number(match[1]); const minor = Number(match[2]);
                    finish(major >= 24 || (major === 23 && minor >= 6) || (major === 22 && minor >= 18));
                });
            } catch { finish(false); }
        });
        versionProbes.set(key, probe);
    }
    return probe;
}

async function findLocalTsNode(scriptPath: string, workspacePath: string | undefined): Promise<{ entry: string; nodeModules: string } | undefined> {
    let folder = path.dirname(scriptPath);
    const boundary = workspacePath ? path.resolve(workspacePath) : folder;
    while (true) {
        const packagePath = path.join(folder, "node_modules", "ts-node", "package.json");
        try {
            const pkg = JSON.parse(await fs.promises.readFile(packagePath, "utf8"));
            const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.["ts-node"];
            if (typeof bin === "string") {
                const entry = path.resolve(path.dirname(packagePath), bin);
                if (await isExecutableFile(entry) || (await fs.promises.stat(entry).catch(() => undefined))?.isFile()) {
                    return { entry, nodeModules: path.dirname(path.dirname(packagePath)) };
                }
            }
        } catch { /* Keep looking toward the workspace root. */ }
        if (folder === boundary || path.dirname(folder) === folder) break;
        const parent = path.dirname(folder);
        if (!workspacePath && parent !== folder) break;
        folder = parent;
    }
    return undefined;
}

async function globalTsNodeEntry(shim: string): Promise<string | undefined> {
    if (!isWindows() || !/\.cmd$/i.test(shim)) return undefined;
    const prefix = path.dirname(shim);
    const packagePath = path.join(prefix, "node_modules", "ts-node", "package.json");
    try {
        const pkg = JSON.parse(await fs.promises.readFile(packagePath, "utf8"));
        const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.["ts-node"];
        if (typeof bin !== "string") return undefined;
        const entry = path.resolve(path.dirname(packagePath), bin);
        return (await fs.promises.stat(entry).catch(() => undefined))?.isFile() ? entry : undefined;
    } catch { return undefined; }
}

async function resolveTypeScriptRunner(scriptPath: string, scriptUri: vscode.Uri, config: vscode.WorkspaceConfiguration, env: NodeJS.ProcessEnv, cwd: string): Promise<{ executable: string; args: string[]; error?: string }> {
    const tsArgs = config.get<string[]>("tsNodeArgs", []);
    const nodeArgs = config.get<string[]>("nodeArgs", []);
    const workspace = vscode.workspace.getWorkspaceFolder(scriptUri)?.uri.fsPath;
    const nodePath = await resolveOnPath("node", env, cwd);
    const local = await findLocalTsNode(scriptPath, workspace);
    if (local) {
        if (!nodePath) return { executable: "", args: [], error: "TypeScript requires Node.js to run the project-local ts-node installation. Install Node.js and restart VS Code after PATH changes." };
        return { executable: nodePath, args: [local.entry, ...tsArgs, scriptPath] };
    }
    const globalTsNode = await resolveOnPath("ts-node", env, cwd);
    if (globalTsNode) {
        if (isBatch(globalTsNode)) {
            const entry = await globalTsNodeEntry(globalTsNode);
            if (entry && nodePath) return { executable: nodePath, args: [entry, ...tsArgs, scriptPath] };
        }
        // A batch shim without a resolvable entry is wrapped by buildProcessSpec's resolveBatch.
        return { executable: globalTsNode, args: [...tsArgs, scriptPath] };
    }
    if (nodePath && await probeNodeVersion(nodePath, env)) return { executable: nodePath, args: [...nodeArgs, scriptPath] };
    return { executable: "", args: [], error: "TypeScript needs local or global ts-node (install with npm install -g ts-node typescript), or Node.js 22.18+, 23.6+ or newer with built-in type stripping. Restart VS Code after PATH changes." };
}

async function resolvePowerShell(args: string[], env: NodeJS.ProcessEnv, cwd: string): Promise<{ executable: string; args: string[] } | string> {
    const pwsh = await resolveOnPath("pwsh", env, cwd);
    // A PATH pwsh.cmd is wrapped by buildProcessSpec's resolveBatch.
    if (pwsh) return { executable: pwsh, args };
    if (isWindows()) {
        const powershell = await resolveOnPath("powershell.exe", env, cwd);
        if (powershell) return { executable: powershell, args };
    }
    return "PowerShell was not found. Install PowerShell 7 so `pwsh` is on PATH, or on Windows use the built-in `powershell.exe`. Restart VS Code after changing PATH.";
}

export async function buildProcessSpec(scriptUri: vscode.Uri, config: vscode.WorkspaceConfiguration): Promise<ProcessLaunchResult> {
    const scriptPath = scriptUri.fsPath;
    const env = { ...process.env };
    const workingDirectory = config.get<WorkingDirectoryType>("workingDirectory", "workspace");
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(scriptUri)?.uri.fsPath;
    const cwd = workingDirectory === "file" ? path.dirname(scriptPath) : workspaceFolder || path.dirname(scriptPath);
    const extension = path.extname(scriptPath).toLowerCase();
    let executable = ""; let args: string[] = [];
    if (extension === ".js") {
        const node = await resolveOnPath("node", env, cwd);
        if (!node) return { ok: false, message: "Node.js was not found on PATH. Install Node.js and restart VS Code after changing PATH." };
        executable = node; args = [...config.get<string[]>("nodeArgs", []), scriptPath];
    } else if (extension === ".ts") {
        const runner = await resolveTypeScriptRunner(scriptPath, scriptUri, config, env, cwd);
        if (runner.error) return { ok: false, message: runner.error };
        executable = runner.executable; args = runner.args;
    } else if (extension === ".py") {
        const python = await getPythonPath(scriptUri);
        executable = python.executable;
        args = [...python.prefix, ...config.get<string[]>("pythonArgs", []), scriptPath];
        Object.assign(env, { PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", PYTHONUNBUFFERED: "1" });
        const resolved = await resolveOnPath(executable, env, cwd);
        if (resolved) executable = resolved;
    } else if (extension === ".ps1") {
        const powershell = await resolvePowerShell([...config.get<string[]>("powershellArgs", ["-ExecutionPolicy", "Bypass"]), "-File", scriptPath], env, cwd);
        if (typeof powershell === "string") return { ok: false, message: powershell };
        executable = powershell.executable; args = powershell.args;
    } else return { ok: false, message: `Unsupported script type: ${extension || "(no extension)"}.` };

    const batch = await resolveBatch(executable, args, env);
    if (typeof batch === "string") return { ok: false, message: batch };
    executable = batch.executable; args = batch.args;
    return { ok: true, spec: { executable, args, env, cwd, displayCommand: display(executable, args), spawnOptions: batch.spawnOptions } };
}

export function killProcessTree(child: cp.ChildProcess, alreadyRequested: () => boolean, markRequested: () => void): void {
    if (alreadyRequested() || child.exitCode !== null || child.signalCode !== null) return;
    markRequested();
    let fallbackAttempted = false;
    const fallback = () => {
        if (fallbackAttempted || child.exitCode !== null || child.signalCode !== null) return;
        fallbackAttempted = true;
        try { child.kill("SIGKILL"); } catch (error) { console.error("Stopping script failed", error); }
    };
    if (!isWindows() || !child.pid) { fallback(); return; }
    try {
        const killer = cp.spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, shell: false, stdio: "ignore" });
        killer.on("error", (error) => { console.error("taskkill failed", error); fallback(); });
        killer.on("close", (code) => { if (code !== 0) { console.error(`taskkill exited with code ${code}`); fallback(); } });
    } catch (error) { console.error("taskkill failed", error); fallback(); }
}
