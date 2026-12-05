import * as vscode from "vscode";
import { RunningProcess } from "./RunningProcess";
import vars from "../vars";
import commands from "../../shared/commands";
import { BaseView, Views } from "../web-view/BaseView";
import { OutputView } from "../web-view/OutputView";

const VIEW_READY_TIMEOUT_MS = 10_000;

class CodeRunner {
    private runningProcess: Map<string, RunningProcess> = new Map();
    
    private get bottomPanelId() {
        return Views.output?.id;
    }

    runProcessWithView = (filePath: string, view: BaseView) => {
        const id = view.id;
        const process = new RunningProcess(view, () => {
            this.runningProcess.delete(id);
        });
        this.runningProcess.set(id, process);
        process.run(filePath);
    }

    private runSeparate = async (filePath: string) => {
        if (vars.extensionContext) {
            const view = new OutputView(vars.extensionContext, "output");
            view.createOutputPanel(filePath);
            await view.whenReady;
            this.runProcessWithView(filePath, view);
        }
    }

    private waitForOutputViewReady = async (timeoutMs: number): Promise<BaseView | undefined> => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            const view = Views.output;
            if (view && !view.disposed && view.panel) {
                const ready = await Promise.race([
                    view.whenReady.then(() => true),
                    new Promise<false>((resolve) => {
                        setTimeout(() => resolve(false), Math.min(50, deadline - Date.now()));
                    }),
                ]);
                if (ready && Views.output === view && !view.disposed && view.panel) return view;
            } else {
                await new Promise((resolve) => {
                    setTimeout(resolve, Math.min(50, deadline - Date.now()));
                });
            }
        }
        return undefined;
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

        const existingProcess = this.runningProcess.get(this.bottomPanelId ?? "");
        if (existingProcess) {
            vscode.window.showErrorMessage("Script is already running.");
            return;
        }

        const currentView = Views.output;
        if (!currentView || currentView.disposed || !currentView.panel) {
            try {
                await vscode.commands.executeCommand("interactiveScript.bottomPanel.focus");
            } catch (error) {
                vscode.window.showErrorMessage(`Could not open Script UI: ${error instanceof Error ? error.message : String(error)}`);
                return;
            }
        }

        const view = await this.waitForOutputViewReady(VIEW_READY_TIMEOUT_MS);
        if (!view) {
            vscode.window.showErrorMessage("Script UI did not become ready within 10 seconds. Try opening the Script UI view and running again.");
            return;
        }
        this.runProcessWithView(filePath, view);
    };

    stop = () => {
        const existingProcess = this.runningProcess.get(this.bottomPanelId ?? "");
        if (existingProcess) {
            existingProcess.stop();
        }
    };

    clear = () => {
        if (Views.output) {
            Views.output.messageToOutput(commands.clear());
        }
    };
}

const codeRunner = new CodeRunner();

export default codeRunner;
