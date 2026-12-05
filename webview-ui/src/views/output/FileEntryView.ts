import type { UiText, ViewMessage } from "../../../../shared/ViewMessage";
import { uiTextToString } from "../../../../shared/ViewMessage";
import commands from "../../../../shared/commands";
import { responseHandler } from "./responseHandler";
import { createKitIconButton } from "../../ui/button";
import { svgIcons } from "../../ui/icons";
import { TextArea } from "../../ui/text-area";
import { TextField } from "../../ui/text-field";
import { renderUiText } from "../../ui/ui-text";
import type { EntryContext, EntryView } from "./entry-types";
import { DialogFrame } from "./DialogFrame";
import "./dialog.css";

type Data = { label?: UiText; filters?: Record<string, string[]>; canSelectMany?: boolean; buttons?: UiText[]; result?: string | string[]; resultButton?: string };
function trimResult(result?: string[] | string): string {
    return Array.isArray(result) ? result.map((line) => line.trim()).filter(Boolean).join("\n") : result?.trim() ?? "";
}
function pathsFromText(text: string): string[] { return text.split("\n").map((line) => line.trim()).filter(Boolean); }

export class FileEntryView implements EntryView {
    private message: ViewMessage;
    private readonly state: { text: string; error: string };
    private readonly frame: DialogFrame;
    private disposed = false;
    private requestGeneration = 0;
    private field?: HTMLInputElement | HTMLTextAreaElement;
    private fieldView?: TextField | TextArea;
    private browseView?: ReturnType<typeof createKitIconButton>;

    constructor(entry: ViewMessage, private readonly context: EntryContext) {
        this.message = entry;
        const data = (entry.data ?? {}) as Data;
        this.state = context.getState("file", { text: trimResult(data.result), error: "" });
        this.frame = new DialogFrame(context, entry, {
            inline: true, active: !data.resultButton, title: undefined, buttons: data.buttons,
            defaults: ["!Proceed"], required: () => !this.state.text.trim(), requiredHint: this.requiredHint(),
            onAnswer: (button) => this.answer(button),
        });
    }

    mount(parent: HTMLElement): void { parent.append(this.frame.root); this.render(); this.focusInitial(); }
    update(entry: ViewMessage): void {
        this.message = entry;
        const data = (entry.data ?? {}) as Data;
        this.requestGeneration++;
        this.frame.update(entry, data.buttons, ["!Proceed"], () => !this.state.text.trim(), this.requiredHint(), (button) => this.answer(button));
        this.render();
        this.context.rowHeightChanged();
    }
    dispose(): void { this.disposed = true; this.requestGeneration++; this.disposeControls(); this.frame.dispose(); }

    private render(): void {
        this.disposeControls();
        const data = (this.message.data ?? {}) as Data;
        const isSave = this.message.command === "file.showSave";
        const multi = !isSave && Boolean(data.canSelectMany);
        const answered = Boolean(data.resultButton);
        this.frame.root.dataset.active = String(!answered);
        this.frame.setAnswered(answered);
        this.frame.body.className = "output-dialog-body output-file-body";
        const label = document.createElement("div"); label.className = "output-inline-label"; label.append(renderUiText(data.label));
        const inputWrap = document.createElement("div"); inputWrap.className = "output-file-input";
        inputWrap.dataset.error = String(Boolean(this.state.error));
        if (multi) {
            const field = new TextArea({ value: this.state.text, rows: 1, disabled: answered, onInput: (value) => this.edit(value) });
            const element = field.mount() as HTMLTextAreaElement; element.dataset.inputRole = "browse"; element.setAttribute("aria-label", uiTextToString(data.label) || "Paths");
            inputWrap.append(field.root); this.fieldView = field; this.field = element;
        } else {
            const field = new TextField({ value: this.state.text, disabled: answered, onInput: (value) => this.edit(value) });
            const element = field.input; element.dataset.inputRole = "browse"; element.setAttribute("aria-label", uiTextToString(data.label) || "Path");
            element.title = this.state.error || this.state.text;
            inputWrap.append(field.root); this.fieldView = field; this.field = element;
            element.addEventListener("keydown", this.onEnter);
        }
        const browse = createKitIconButton(svgIcons.SearchIcon, () => { void this.browse(); }, { title: "Search file", disabled: answered });
        inputWrap.append(browse.mount()); this.browseView = browse;
        this.frame.body.replaceChildren(label, inputWrap);
        if (this.state.error) { const error = document.createElement("div"); error.className = "output-file-error"; error.textContent = this.state.error; this.frame.body.append(error); }
        this.frame.refreshRequired(!this.state.text.trim(), this.requiredHint());
    }

    private readonly onEnter = (event: KeyboardEvent): void => {
        if (event.key !== "Enter" || event.shiftKey) return;
        event.preventDefault(); this.submitDefault();
    };
    private edit(value: string): void {
        this.requestGeneration++;
        this.state.text = value; this.state.error = "";
        this.context.setState("file", this.state);
        const inputWrap = this.frame.body.querySelector<HTMLElement>(".output-file-input");
        if (inputWrap) inputWrap.dataset.error = "false";
        if (this.field) this.field.title = value;
        const error = this.frame.body.querySelector(".output-file-error");
        error?.remove();
        this.frame.refreshRequired(!value.trim(), this.requiredHint());
        this.context.rowHeightChanged();
    }
    private async browse(): Promise<void> {
        if (this.isAnswered() || this.disposed) return;
        const generation = ++this.requestGeneration;
        const data = (this.message.data ?? {}) as Data;
        const currentPaths = pathsFromText(this.state.text);
        let request: ViewMessage;
        if (this.message.command === "file.showOpen") {
            request = commands.fileOpen({ canSelectMany: data.canSelectMany, label: uiTextToString(data.label), result: currentPaths, filters: data.filters });
        } else if (this.message.command === "file.showOpenFolder") {
            request = commands.fileOpenFolder({ canSelectMany: data.canSelectMany, label: uiTextToString(data.label), result: currentPaths });
        } else {
            request = commands.fileSave({ label: uiTextToString(data.label), filters: data.filters });
        }
        const response = await responseHandler.sendRequest(request);
        if (!this.isCurrent(generation)) return;
        const result = (response.data as { result?: string[] | string } | undefined)?.result;
        this.state.text = trimResult(result); this.state.error = "";
        this.context.setState("file", this.state); this.render(); this.focusField(); this.context.rowHeightChanged();
    }
    private async answer(button: string): Promise<ViewMessage | undefined> {
        const data = (this.message.data ?? {}) as Data;
        const generation = ++this.requestGeneration;
        const result: string | string[] = this.message.command === "file.showSave" ? this.state.text.trim() : pathsFromText(this.state.text);
        if (this.message.command !== "file.showSave") {
            for (const path of result as string[]) {
                const existsResponse = await responseHandler.sendRequest(commands.fileExists({ path }));
                if (!this.isCurrent(generation)) return undefined;
                const exists = (existsResponse.data as { exists?: boolean } | undefined)?.exists ?? false;
                if (!exists) {
                    const kind = this.message.command === "file.showOpenFolder" ? "Folder" : "File";
                    this.state.error = `${kind} not found: ${path}`; this.context.setState("file", this.state); this.render(); this.context.rowHeightChanged();
                    this.focusField();
                    return undefined;
                }
            }
        }
        return { ...this.message, data: { ...data, result, resultButton: button } };
    }
    private submitDefault(): void {
        const buttons = [...this.frame.buttonRow.querySelectorAll<HTMLButtonElement>("button")];
        const marked = buttons.filter((button) => button.dataset.requiresValue === "true");
        const selected = marked.length ? marked.find((button) => !button.disabled) : buttons.find((button) => !button.disabled);
        selected?.click();
    }
    private requiredHint(): string { return `Input ${this.message.command === "file.showOpenFolder" ? "folder" : "file"} path to proceed.`; }
    private isAnswered(): boolean { return Boolean((this.message.data as Data | undefined)?.resultButton); }
    private isCurrent(generation: number): boolean { return !this.disposed && generation === this.requestGeneration && !this.isAnswered(); }
    private focusInitial(): void {
        if (this.isAnswered() || this.context.getState("focused", false)) return;
        this.focusField();
        if (this.field?.isConnected) this.context.setState("focused", true);
    }
    private focusField(): void { if (this.field?.isConnected && !this.isAnswered()) this.field.focus(); }
    private disposeControls(): void {
        this.field?.removeEventListener("keydown", this.onEnter as EventListener);
        this.fieldView?.dispose(); this.browseView?.dispose();
        this.field = undefined; this.fieldView = undefined; this.browseView = undefined;
    }
}
