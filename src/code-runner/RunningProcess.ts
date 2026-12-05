import * as cp from "child_process";
import * as vscode from "vscode";
import * as path from "path";
import { contextScriptRunning } from "../constants";
import commands from "../../shared/commands";
import { commandLine } from "../../shared/constants";
import { ViewMessage } from "../../shared/ViewMessage";
import { SubscriptionObject } from "../utils/events";
import { isScriptStopCommand } from "../../shared/commands/script";
import {
    isOnConsoleCommand,
    isOnConsoleLogCommand,
    OnConsoleCommand,
} from "../../shared/commands/on-console";
import {
    isOutputClearCommand,
    isOutputCommand,
} from "../../shared/commands/output";
import { clearOutput, writeOutput } from "../utils/output-channel";
import { handleColorCoding } from "./handleColorCoding";
import { BaseView } from "../web-view/BaseView";
import { LineReader } from "./LineReader";
import { buildProcessSpec, killProcessTree } from "./processLaunch";
import { handleHostCommand } from "../utils/hostCommands";
import { isHelloCommand } from "../../shared/commands/hello";
import { PROTOCOL_VERSION } from "../../shared/protocol";
import { isOffConsoleCommand } from "../../shared/commands/off-console";

// Output reader timing and protocol markers.
/** Flush legacy PowerShell commands that omit their physical newline. */
const STDOUT_IDLE_FLUSH_MS = 50;
/** Finish even if a descendant keeps the child's output pipes open. */
const CLOSE_AFTER_EXIT_GRACE_MS = 500;

export type LaunchOutcome =
    | { started: true }
    | { started: false; error: string; code: string };

export class RunningProcess extends vscode.Disposable {
    private child: cp.ChildProcessWithoutNullStreams | null = null;
    private fileName: string = "";
    private view?: BaseView;
    private viewIsBottomPanel = false;
    private subscriptions: SubscriptionObject[] = [];
    private onConsoleLog: OnConsoleCommand | undefined;
    private onConsoleError: OnConsoleCommand | undefined;
    private stdoutReader!: LineReader;
    private stderrReader!: LineReader;
    private stdoutIdleTimer: ReturnType<typeof setTimeout> | undefined;
    private closeAfterExitTimer: ReturnType<typeof setTimeout> | undefined;
    private exitCode: number | null = null;
    private closeHandled = false;
    private killRequested = false;
    private runningState = false;
    private launchPending = false;
    private cancelled = false;
    private settled = true;
    private spawnFailed = false;
    private spawned = false;
    private stdinErrorReported = false;
    private helloSeen = false;
    private launchResolver: ((outcome: LaunchOutcome) => void) | undefined;

    private settleLaunch = (outcome: LaunchOutcome) => {
        const resolve = this.launchResolver;
        this.launchResolver = undefined;
        resolve?.(outcome);
    };

    constructor(view: BaseView, callOnDispose: () => any) {
        super(callOnDispose);
        this.stdoutReader = new LineReader((line) => this.handleStdoutLine(line));
        this.stderrReader = new LineReader(this.onError);
        this.view = view;
        this.viewIsBottomPanel = view.isBottomPanel;

        const onDispose = view.onDispose.subscribe(() => {
            this.view = undefined;
            this.dispose();
        });
        if (onDispose) {
            this.subscriptions.push(onDispose);
        }

        const onMessage = view.onOutputMessage.subscribe(this.onWebViewMessage);
        if (onMessage) {
            this.subscriptions.push(onMessage);
        }
    }

    get isRunning() {
        return this.runningState;
    }

    private set isRunning(value: boolean) {
        if (this.viewIsBottomPanel) {
            vscode.commands.executeCommand(
                "setContext",
                contextScriptRunning,
                value
            );
        }

        this.runningState = value;
    }

    stop = () => {
        if (this.launchPending) {
            this.cancelled = true;
            this.finishWithoutChild();
        }
        if (this.child) {
            this.killProcess(this.child);
        }
    };

    private killProcess = (child: cp.ChildProcessWithoutNullStreams) => {
        killProcessTree(child, () => this.killRequested, () => { this.killRequested = true; });
    };

    clear = () => {
        this.view?.messageToOutput(commands.clear());
    };

    private onLine = (line: string) => {
        if (this.handleCommand(line)) return;

        if (this.onConsoleLog) {
            const message = { ...this.onConsoleLog, data: line };
            this.sendToProcess(message);
            return;
        }

        this.view?.messageToOutput(commands.log.log(handleColorCoding(line)));
    };

    private onError = (error: string) => {
        if (this.onConsoleError) {
            const message = { ...this.onConsoleError, data: error };
            this.sendToProcess(message);
            return;
        }

        this.view?.messageToOutput(
            commands.log.error(handleColorCoding(error))
        );
    };

    private onStdout = (data: Buffer) => {
        if (!this.isRunning) return;
        this.stdoutReader.write(data);
        this.armStdoutIdleFlush();
    };

    private handleStdoutLine = (line: string) => {
        if (!this.child) return;
        if (!line.startsWith(commandLine)) {
            this.onLine(line);
            return;
        }

        let cursor = 0;
        while (cursor < line.length) {
            const markerAt = line.indexOf(commandLine, cursor);
            if (markerAt === -1) {
                if (cursor < line.length) this.onLine(line.slice(cursor));
                return;
            }
            if (markerAt > cursor) {
                this.onLine(line.slice(cursor, markerAt));
            }
            const objectStart = this.skipWhitespace(line, markerAt + commandLine.length);
            const objectEnd = this.findJsonObjectEnd(line, objectStart);
            if (objectEnd === -1) {
                const nextMarker = this.findNextMarkerOutsideString(line, markerAt + commandLine.length);
                const end = nextMarker === -1 ? line.length : nextMarker;
                this.onLine(line.slice(markerAt, end));
                cursor = end;
                continue;
            }

            const parsed = this.parseCommandObject(line.slice(objectStart, objectEnd));
            if (!parsed.ok) {
                const nextMarker = this.findNextMarkerOutsideString(line, objectEnd);
                const end = nextMarker === -1 ? line.length : nextMarker;
                this.onLine(line.slice(markerAt, end));
                cursor = end;
                continue;
            }
            if (!parsed.value?.command) {
                this.onLine(line.slice(markerAt, objectEnd));
            } else {
                this.handleCommand(parsed.value);
            }

            const afterWhitespace = this.skipWhitespace(line, objectEnd);
            if (line.startsWith(commandLine, afterWhitespace)) {
                cursor = afterWhitespace;
            } else {
                if (objectEnd < line.length) this.onLine(line.slice(objectEnd));
                return;
            }
        }
    };

    private onStderr = (data: Buffer) => {
        if (!this.isRunning) return;
        this.stderrReader.write(data);
    };

    private onExit = (code: number | null) => {
        if (this.closeHandled || !this.child) return;
        this.exitCode = code;
        this.clearCloseAfterExitTimer();
        this.closeAfterExitTimer = setTimeout(() => {
            this.onClose(this.exitCode);
        }, CLOSE_AFTER_EXIT_GRACE_MS);
    };

    private onClose = (code: number | null) => {
        this.clearCloseAfterExitTimer();
        if (this.closeHandled || !this.child) return;
        this.closeHandled = true;
        this.launchPending = false;
        this.settled = true;
        this.clearStdoutIdleFlush();
        this.stdoutReader.end();
        this.stderrReader.end();
        if (!this.spawnFailed) this.view?.messageToOutput(
            commands.log.log([
                {
                    text: `[ ${this.fileName} ]`,
                    styles: { color: "lightseagreen" },
                },
                ` exit code ${code}`,
            ])
        );
        this.view?.messageToOutput(commands.script.stop());
        this.dispose();
    };

    private clearCloseAfterExitTimer = () => {
        if (this.closeAfterExitTimer) clearTimeout(this.closeAfterExitTimer);
        this.closeAfterExitTimer = undefined;
    };

    private armStdoutIdleFlush = () => {
        this.clearStdoutIdleFlush();
        this.stdoutIdleTimer = setTimeout(() => {
            this.stdoutIdleTimer = undefined;
            if (!this.child) return;
            const tail = this.stdoutReader.takeTail();
            const consumed = this.dispatchCompleteCommandPrefix(tail);
            this.stdoutReader.restoreTail(tail.slice(consumed));
        }, STDOUT_IDLE_FLUSH_MS);
    };

    private clearStdoutIdleFlush = () => {
        if (this.stdoutIdleTimer) clearTimeout(this.stdoutIdleTimer);
        this.stdoutIdleTimer = undefined;
    };

    private dispatchCompleteCommandPrefix = (tail: string): number => {
        let cursor = this.skipWhitespace(tail, 0);
        if (!tail.startsWith(commandLine, cursor)) return 0;
        let consumed = 0;
        while (tail.startsWith(commandLine, cursor)) {
            const objectStart = this.skipWhitespace(tail, cursor + commandLine.length);
            const objectEnd = this.findJsonObjectEnd(tail, objectStart);
            if (objectEnd === -1) break;
            const parsed = this.parseCommandObject(tail.slice(objectStart, objectEnd));
            if (!parsed.ok || !parsed.value?.command) break;
            this.handleCommand(parsed.value);
            consumed = objectEnd;
            const afterWhitespace = this.skipWhitespace(tail, objectEnd);
            if (!tail.startsWith(commandLine, afterWhitespace)) break;
            consumed = afterWhitespace;
            cursor = afterWhitespace;
        }
        return consumed;
    };

    private skipWhitespace = (text: string, start: number) => {
        let cursor = start;
        while (cursor < text.length && /\s/.test(text[cursor])) cursor++;
        return cursor;
    };

    /** Returns the exclusive end of one balanced JSON object, or -1 if incomplete/invalidly balanced. */
    private findJsonObjectEnd = (text: string, start: number): number => {
        if (text[start] !== "{") return -1;
        const stack: string[] = [];
        let inString = false;
        let escaped = false;
        for (let i = start; i < text.length; i++) {
            const char = text[i];
            if (inString) {
                if (escaped) escaped = false;
                else if (char === "\\") escaped = true;
                else if (char === '"') inString = false;
                continue;
            }
            if (char === '"') {
                inString = true;
            } else if (char === "{" || char === "[") {
                stack.push(char);
            } else if (char === "}" || char === "]") {
                const open = stack.pop();
                if ((char === "}" && open !== "{") || (char === "]" && open !== "[")) return -1;
                if (!stack.length) return i + 1;
            }
        }
        return -1;
    };

    private findNextMarkerOutsideString = (text: string, start: number): number => {
        let inString = false;
        let escaped = false;
        for (let i = start; i < text.length; i++) {
            const char = text[i];
            if (inString) {
                if (escaped) escaped = false;
                else if (char === "\\") escaped = true;
                else if (char === '"') inString = false;
            } else if (char === '"') {
                inString = true;
            } else if (text.startsWith(commandLine, i)) {
                return i;
            }
        }
        return -1;
    };

    private parseCommandObject = (json: string): { ok: true; value: any } | { ok: false } => {
        try {
            return { ok: true, value: JSON.parse(json) };
        } catch {
            return { ok: false };
        }
    };

    private sendToProcess = (message: ViewMessage<any>) => {
        if (!this.child) return;
        if (!this.child.stdin.writable) {
            this.logStdinError("stdin is not writable; the script may have exited");
            return;
        }
        const line = `${commandLine}${JSON.stringify(message)}\n`;
        try {
            this.child.stdin.write(line, (error) => {
                if (error) this.logStdinError(error);
            });
        } catch (error) {
            this.logStdinError(error);
        }
    };

    /** A reply that reaches a script which closed stdin or exited is expected; log it once, never in the panel. */
    private logStdinError = (error: unknown) => {
        if (this.stdinErrorReported) return;
        this.stdinErrorReported = true;
        console.warn("Script stdin is no longer available:", error instanceof Error ? error.message : String(error));
    };

    private onWebViewMessage = (message?: ViewMessage<any>) => {
        if (message?.command) {
            if (isScriptStopCommand(message)) {
                this.stop();
                return;
            }

            this.sendToProcess(message);
        }
    };

    run = async (filePath: string, agentNotice?: string): Promise<LaunchOutcome> => {
        this.clearCloseAfterExitTimer();
        this.exitCode = null;
        this.clearStdoutIdleFlush();
        this.stdoutReader = new LineReader((line) => this.handleStdoutLine(line));
        this.stderrReader = new LineReader(this.onError);
        this.closeHandled = false;
        this.fileName = path.basename(filePath);
        this.isRunning = true;
        this.launchPending = true;
        this.cancelled = false;
        this.settled = false;
        this.spawnFailed = false;
        this.spawned = false;
        this.stdinErrorReported = false;
        this.helloSeen = false;
        this.view?.messageToOutput(commands.script.start(filePath));
        if (agentNotice) this.view?.messageToOutput(commands.log.info(agentNotice), "agent");
        this.killRequested = false;
        const launch = new Promise<LaunchOutcome>((resolve: (outcome: LaunchOutcome) => void) => { this.launchResolver = resolve; });
        try {
            const scriptUri = vscode.Uri.file(filePath);
            const config = vscode.workspace.getConfiguration("interactiveScript", scriptUri);
            const result = await buildProcessSpec(scriptUri, config);
            if (this.cancelled || this.settled) return await launch;
            if (!result.ok) { this.failLaunch(result.message, "launch-failed"); return await launch; }
            const spec = result.spec;
            this.view?.messageToOutput(commands.log.log([
                { text: `[ ${this.fileName} ]`, styles: { color: "lightseagreen" } },
                ` ${spec.displayCommand}`,
            ]));
            let child: cp.ChildProcessWithoutNullStreams;
            try {
                child = cp.spawn(spec.executable, spec.args, {
                    cwd: spec.cwd, env: spec.env, shell: false, windowsHide: true, ...spec.spawnOptions,
                });
            } catch (error) { this.failLaunch(this.launchErrorMessage(error, spec.executable, spec.cwd), "spawn-failed"); return await launch; }
            this.child = child;
            child.on("error", (error) => {
                if (this.settled) return;
                this.spawnFailed = true;
                const message = this.launchErrorMessage(error, spec.executable, spec.cwd);
                if (!this.spawned) this.failLaunch(message, "spawn-failed");
                else {
                    this.view?.messageToOutput(commands.log.error(message));
                    this.dispose();
                }
            });
            child.once("spawn", () => {
                if (this.settled) return;
                this.spawned = true;
                this.launchPending = false;
                this.settleLaunch({ started: true });
            });
            child.stdin.on("error", this.logStdinError);
            child.stdout.on("data", this.onStdout);
            child.stderr.on("data", this.onStderr);
            child.on("exit", this.onExit);
            child.on("close", this.onClose);
            return await launch;
        } catch (error) {
            if (!this.cancelled && !this.settled) this.failLaunch(`Could not prepare script launch: ${error instanceof Error ? error.message : String(error)}`, "launch-failed");
            return await launch;
        }
    };

    private launchErrorMessage = (error: unknown, executable: string, cwd: string) => {
        const detail = error instanceof Error ? error.message : String(error);
        return `Could not start ${executable} from working directory ${cwd}: ${detail}. Check the runtime installation, PATH and workingDirectory setting.`;
    };

    private failLaunch = (message: string, code: string) => {
        if (this.settled) return;
        this.view?.messageToOutput(commands.log.error(message));
        this.settleLaunch({ started: false, error: message, code });
        this.finishWithoutChild();
    };

    private finishWithoutChild = () => {
        if (this.settled) return;
        this.settleLaunch({ started: false, error: "Script launch was cancelled.", code: "cancelled" });
        this.settled = true;
        this.launchPending = false;
        this.isRunning = false;
        this.child = null;
        this.view?.messageToOutput(commands.script.stop());
        this.dispose();
    };

    // ToDo: Implement debugging for scripts
    // public debugScript = async (filePath: string) => {
    //     this.isRunning = true;
    //     this.view?.messageToOutput(commands.script.start(filePath));

    //     const config = vscode.workspace.getConfiguration('interactiveScript');
    //     const fileExtension = path.extname(filePath);
    //     const debugPort = 9229; // Use a fixed or configurable debug port

    //     let command = "node";
    //     let args: string[] = [];
    //     let type = "node"; // Debugger type

    //     if (fileExtension === ".ts") {
    //         command = "ts-node";
    //         args = config.get<string[]>('tsNodeArgs', []);
    //         args.unshift(`--inspect-brk=${debugPort}`); // Add debug flag
    //     } else if (fileExtension === ".js") {
    //         command = "node";
    //         args = config.get<string[]>('nodeArgs', []);
    //         args.unshift(`--inspect-brk=${debugPort}`); // Add debug flag
    //     } else {
    //         vscode.window.showWarningMessage(`Debugging is currently only supported for JavaScript (.js) and TypeScript (.ts) files. Found: ${fileExtension}`);
    //         this.isRunning = false;
    //         return;
    //     }

    //     const workingDirectoryOption = config.get<WorkingDirectoryType>('workingDirectory');
    //     let workDirectory = path.dirname(filePath);
    //     if (workingDirectoryOption !== "file") {
    //         const workspaceFolders = vscode.workspace.workspaceFolders;
    //         if (workspaceFolders && workspaceFolders.length > 0) {
    //             workDirectory = workspaceFolders[0].uri.fsPath;
    //         }
    //     }

    //     args.push(filePath);
    //     this.fileName = path.basename(filePath);
    //     this.view?.messageToOutput(
    //         commands.log.log([
    //             { text: `[ ${this.fileName} ]`, styles: { color: "lightseagreen" } },
    //             ` (Debug) "${command}" ${args.map(arg => ` "${arg}"`).join(" ")}`,
    //         ])
    //     );

    //     this.child = cp.spawn(`"${command}"`, args.map(arg => `"${arg}"`), {
    //         cwd: workDirectory,
    //         shell: true,
    //     });

    //     this.child.stdout.on("data", this.onStdout);
    //     this.child.stderr.on("data", this.onStderr);
    //     this.child.on("exit", this.onExit);

    //     // --- Start Debug Session Programmatically ---
    //     const workspaceFolders = vscode.workspace.workspaceFolders;
    //     let rootPath = workspaceFolders && workspaceFolders.length > 0 ? workspaceFolders[0].uri.fsPath : undefined;

    //     // Ensure a workspace folder is open for 'localRoot'
    //     if (!rootPath) {
    //         vscode.window.showErrorMessage("Cannot debug: No workspace folder is open.");
    //         this.isRunning = false;
    //         return;
    //     }

    //     const debugConfiguration: vscode.DebugConfiguration = {
    //         name: "Interactive Script Debugger",
    //         type: type, // 'node' for JS/TS
    //         request: "attach",
    //         port: debugPort,
    //         host: "localhost",
    //         protocol: "inspector", // Node.js default
    //         // Important for sourcemaps if debugging TypeScript
    //         localRoot: rootPath,
    //         remoteRoot: rootPath,
    //         // You can add more options if needed, e.g., "skipFiles"
    //     };

    //     // Wait a small moment to ensure the process has started and debug port is open
    //     await new Promise(resolve => setTimeout(resolve, 500));

    //     // Start the debug session
    //     vscode.debug.startDebugging(vscode.workspace.getWorkspaceFolder(vscode.Uri.file(filePath)), debugConfiguration)
    //         .then(
    //             success => {
    //                 if (success) {
    //                     vscode.window.showInformationMessage("Debugger attached successfully!");
    //                     // Optionally, auto-switch to debug view
    //                     // vscode.commands.executeCommand('workbench.view.debug');
    //                 } else {
    //                     vscode.window.showErrorMessage("Failed to attach debugger.");
    //                     this.isRunning = false;
    //                 }
    //             },
    //             err => {
    //                 vscode.window.showErrorMessage(`Error starting debugger: ${err.message}`);
    //                 this.isRunning = false;
    //             }
    //         );
    // };

    private handleCommand = (commandObj: any): boolean => {
        if (!commandObj?.command) return false;

        if (commandObj.command === "hello") {
            if (isHelloCommand(commandObj) && !this.helloSeen) {
                this.helloSeen = true;
                if (commandObj.data.protocol > PROTOCOL_VERSION) {
                    const { library, version, protocol } = commandObj.data;
                    this.view?.messageToOutput(commands.log.warn(
                        `Interactive Script ${library} library ${version} uses protocol ${protocol}; update the Interactive Script extension.`
                    ));
                }
            }
            return true;
        }

        if (handleHostCommand(commandObj, (response) => this.sendToProcess(response))) return true;

        if (isOffConsoleCommand(commandObj)) {
            // Clear only the subscription this off command names (same commandId); a newer one stays active.
            const commandId = commandObj.commandId;
            if (commandObj.command === "off.console.log") {
                if (this.onConsoleLog?.commandId === commandId) this.onConsoleLog = undefined;
            } else if (this.onConsoleError?.commandId === commandId) {
                this.onConsoleError = undefined;
            }
            return true;
        }

        if (isOnConsoleCommand(commandObj)) {
            if (isOnConsoleLogCommand(commandObj)) {
                this.onConsoleLog = commandObj;
            } else {
                this.onConsoleError = commandObj;
            }
        } else if (isOutputCommand(commandObj)) {
            writeOutput(commandObj.data ?? "");
        } else if (isOutputClearCommand(commandObj)) {
            clearOutput();
        } else {
            this.view?.messageToOutput(commandObj);
        }
        return true;
    };

    dispose = (): any => {
        this.settleLaunch({ started: false, error: "Script view was closed before the process started.", code: "view-disposed" });
        if (this.launchPending) this.cancelled = true;
        if (this.child) this.killProcess(this.child);
        this.child = null;
        this.settled = true;
        this.launchPending = false;
        this.clearCloseAfterExitTimer();
        this.clearStdoutIdleFlush();
        this.isRunning = false;
        this.subscriptions.forEach((s) => s.unsubscribe());
        this.subscriptions = [];
        super.dispose();
    };
}
