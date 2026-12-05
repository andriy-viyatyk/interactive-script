import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import { RunningProcess, LaunchOutcome } from "./RunningProcess";
import vars from "../vars";
import commands from "../../shared/commands";
import { BaseView, Views } from "../web-view/BaseView";
import { OutputView } from "../web-view/OutputView";
import { ensureOutputViewReady } from "../web-view/outputViewReady";

export type RunningScriptSnapshot = {
    file: string;
    panel: "bottom" | "separate";
    startedBy: "agent" | "user";
    since: string;
};

type ProcessRecord = {
    process?: RunningProcess;
    canonicalFile: string;
    displayFile: string;
    panel: "bottom" | "separate";
    startedBy: "agent" | "user";
    since?: string;
    cancel?: () => void;
};

const READY_TIMEOUT_MS = 10_000;

class CodeRunner {
    private runningProcess = new Map<string, ProcessRecord>();
    private bottomReservation: object | undefined;

    private get bottomPanelId() { return Views.output?.id; }

    private async canonicalFile(filePath: string): Promise<string> {
        try { return await fs.promises.realpath(filePath); }
        catch { return path.resolve(filePath); }
    }

    private displayFile(filePath: string): string {
        const uri = vscode.Uri.file(filePath);
        const folder = vscode.workspace.getWorkspaceFolder(uri);
        if (!folder) return path.resolve(filePath);
        return path.relative(folder.uri.fsPath, filePath).split(path.sep).join("/");
    }

    private async waitUntilReady(view: BaseView): Promise<void> {
        if (view.disposed) throw Object.assign(new Error("Script UI view was closed before becoming ready."), { code: "view-disposed" });
        let timeout: ReturnType<typeof setTimeout> | undefined;
        let disposeSubscription: { unsubscribe: () => void } | undefined;
        const disposed = new Promise<never>((_resolve: (value: never | PromiseLike<never>) => void, reject: (reason?: unknown) => void) => {
            disposeSubscription = view.onDispose.subscribe(() => reject(Object.assign(new Error("Script UI view was closed before becoming ready."), { code: "view-disposed" })));
        });
        const timedOut = new Promise<never>((_resolve: (value: never | PromiseLike<never>) => void, reject: (reason?: unknown) => void) => {
            timeout = setTimeout(() => reject(Object.assign(new Error("Script UI did not become ready within 10 seconds."), { code: "view-not-ready" })), READY_TIMEOUT_MS);
        });
        try { await Promise.race([view.whenReady, disposed, timedOut]); }
        finally {
            if (timeout) clearTimeout(timeout);
            disposeSubscription?.unsubscribe();
        }
        if (view.disposed || !view.panel) throw Object.assign(new Error("Script UI view was closed before becoming ready."), { code: "view-disposed" });
    }

    runProcessWithView = async (filePath: string, view: BaseView, startedBy: "agent" | "user" = "user", reservation?: ProcessRecord, pendingBottomReservation?: object): Promise<LaunchOutcome> => {
        const id = view.id;
        const existing = this.runningProcess.get(id);
        if (existing && existing !== reservation) return { started: false, error: "A script is already running in this panel.", code: "busy" };
        let bottomToken: object | undefined;
        if (view.isBottomPanel) {
            if ([...this.runningProcess.values()].some((record) => record.panel === "bottom") || (this.bottomReservation && this.bottomReservation !== pendingBottomReservation)) {
                return { started: false, error: "A script is already running in the bottom panel.", code: "busy" };
            }
            bottomToken = pendingBottomReservation ?? {};
            this.bottomReservation = bottomToken;
        }
        const canonicalFile = await this.canonicalFile(filePath);
        if (reservation && this.runningProcess.get(id) !== reservation) {
            return { started: false, error: "Script launch was cancelled.", code: "cancelled" };
        }
        if (bottomToken && this.bottomReservation !== bottomToken) return { started: false, error: "Script launch was cancelled.", code: "cancelled" };
        if (view.disposed || !view.panel) {
            if (reservation && this.runningProcess.get(id) === reservation) this.runningProcess.delete(id);
            if (bottomToken && this.bottomReservation === bottomToken) this.bottomReservation = undefined;
            return { started: false, error: "Script view was closed before the process started.", code: "view-disposed" };
        }
        const record: ProcessRecord = reservation ?? {
            canonicalFile,
            displayFile: this.displayFile(filePath),
            panel: view.isBottomPanel ? "bottom" : "separate",
            startedBy,
        };
        let process: RunningProcess;
        process = new RunningProcess(view, () => {
            if (this.runningProcess.get(id) === record) this.runningProcess.delete(id);
        });
        record.process = process;
        this.runningProcess.set(id, record);
        if (bottomToken && this.bottomReservation === bottomToken) this.bottomReservation = undefined;
        if (startedBy === "agent") view.messageToOutput(commands.log.info(`Started by an agent: ${record.displayFile}`), "agent");
        const outcome = await process.run(filePath);
        if (outcome.started) record.since = new Date().toISOString();
        return outcome;
    };

    runSeparate = async (filePath: string): Promise<LaunchOutcome> => {
        if (!vars.extensionContext) return { started: false, error: "The extension is not active.", code: "launch-failed" };
        const view = new OutputView(vars.extensionContext, "output");
        view.createOutputPanel(filePath);
        const record: ProcessRecord = {
            canonicalFile: await this.canonicalFile(filePath),
            displayFile: this.displayFile(filePath),
            panel: "separate",
            startedBy: "user",
        };
        this.runningProcess.set(view.id, record);
        record.cancel = () => { view.panel?.dispose?.(); };
        try {
            await this.waitUntilReady(view);
            record.cancel = undefined;
            const outcome = await this.runProcessWithView(filePath, view, "user", record);
            return outcome;
        } catch (error) {
            if (this.runningProcess.get(view.id) === record) this.runningProcess.delete(view.id);
            record.cancel?.();
            const failure = error as Error & { code?: string };
            return { started: false, error: failure.message, code: failure.code ?? "view-not-ready" };
        }
    };

    runAgent = async (filePath: string, separate: boolean): Promise<{ started: true; file: string; panel: "bottom" | "separate" } | { started: false; error: string; code: string }> => {
        if (!separate && (this.bottomReservation || [...this.runningProcess.values()].some((record) => record.panel === "bottom"))) {
            return { started: false, error: "A script is already running in the bottom panel.", code: "busy" };
        }
        if (separate) {
            if (!vars.extensionContext) return { started: false, error: "The extension is not active.", code: "launch-failed" };
            const view = new OutputView(vars.extensionContext, "output");
            view.createOutputPanel(filePath);
            const record: ProcessRecord = {
                canonicalFile: await this.canonicalFile(filePath),
                displayFile: this.displayFile(filePath),
                panel: "separate",
                startedBy: "agent",
            };
            this.runningProcess.set(view.id, record);
            record.cancel = () => { view.panel?.dispose?.(); };
            try {
                await this.waitUntilReady(view);
                record.cancel = undefined;
                if (this.runningProcess.get(view.id) !== record) {
                    return { started: false, error: "Script launch was cancelled.", code: "cancelled" };
                }
                const outcome = await this.runProcessWithView(filePath, view, "agent", record);
                if (!outcome.started) return outcome;
                const live = this.runningProcess.get(view.id);
                if (live) live.since = new Date().toISOString();
                return { started: true, file: record.displayFile, panel: "separate" };
            } catch (error) {
                if (this.runningProcess.get(view.id) === record) this.runningProcess.delete(view.id);
                record.cancel?.();
                const failure = error as Error & { code?: string };
                return { started: false, error: failure.message, code: failure.code ?? "view-not-ready" };
            }
        }
        const bottomToken = {};
        this.bottomReservation = bottomToken;
        let view: BaseView;
        try { view = await ensureOutputViewReady(true); }
        catch (error) {
            if (this.bottomReservation === bottomToken) this.bottomReservation = undefined;
            const failure = error as Error & { code?: string };
            return { started: false, error: failure.message, code: failure.code ?? "view-not-ready" };
        }
        const bottomCancelled = this.bottomReservation !== bottomToken;
        const bottomBusy = [...this.runningProcess.values()].some((record) => record.panel === "bottom");
        if (bottomCancelled || bottomBusy) {
            if (this.bottomReservation === bottomToken) this.bottomReservation = undefined;
            return bottomCancelled
                ? { started: false, error: "Script launch was cancelled.", code: "cancelled" }
                : { started: false, error: "A script is already running in the bottom panel.", code: "busy" };
        }
        const outcome = await this.runProcessWithView(filePath, view, "agent", undefined, bottomToken);
        if (!outcome.started) return outcome;
        const record = this.runningProcess.get(view.id);
        if (record) record.since = new Date().toISOString();
        return { started: true, file: this.displayFile(filePath), panel: "bottom" };
    };

    listRunning = (): RunningScriptSnapshot[] => [...this.runningProcess.values()]
        .filter((record): record is ProcessRecord & { since: string } => Boolean(record.since && record.process?.isRunning))
        .map(({ displayFile, panel, startedBy, since }) => ({ file: displayFile, panel, startedBy, since }));

    stop = () => {
        const existing = this.runningProcess.get(this.bottomPanelId ?? "");
        existing?.process?.stop();
    };

    stopAgent = (): number => {
        if (this.bottomReservation) {
            this.bottomReservation = undefined;
            return 1;
        }
        const existing = this.runningProcess.get(this.bottomPanelId ?? "");
        if (!existing) return 0;
        if (existing.process) existing.process.stop();
        else existing.cancel?.();
        return 1;
    };

    stopFile = async (filePath: string): Promise<number> => {
        const canonicalFile = await this.canonicalFile(filePath);
        const matches = [...this.runningProcess.entries()].filter(([id, record]) => id !== this.bottomPanelId && record.panel === "separate" && record.canonicalFile === canonicalFile);
        for (const [id, record] of matches) {
            record.process?.stop();
            record.cancel?.();
            if (!record.process && this.runningProcess.get(id) === record) this.runningProcess.delete(id);
        }
        return matches.length;
    };

    runFile = async (filePath: string, document: vscode.TextDocument, inSeparateOutput?: boolean) => {
        if (document.isUntitled) {
            vscode.window.showErrorMessage("Untitled documents cannot be run.");
            return;
        }
        try {
            if (!(await document.save())) return;
        } catch (error) {
            vscode.window.showErrorMessage(`Could not save the script before running: ${error instanceof Error ? error.message : String(error)}`);
            return;
        }
        if (inSeparateOutput) {
            await this.runSeparate(filePath);
            return;
        }
        if (this.bottomReservation || [...this.runningProcess.values()].some((record) => record.panel === "bottom")) {
            vscode.window.showErrorMessage("Script is already running.");
            return;
        }
        let view: BaseView;
        try { view = await ensureOutputViewReady(true); }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            vscode.window.showErrorMessage(message.startsWith("Could not open") ? message : "Script UI did not become ready within 10 seconds. Try opening the Script UI view and running again.");
            return;
        }
        if (this.bottomReservation || [...this.runningProcess.values()].some((record) => record.panel === "bottom")) {
            vscode.window.showErrorMessage("Script is already running.");
            return;
        }
        await this.runProcessWithView(filePath, view, "user");
    };

    clear = () => {
        if (Views.output) Views.output.messageToOutput(commands.clear());
    };
}

const codeRunner = new CodeRunner();
export default codeRunner;
