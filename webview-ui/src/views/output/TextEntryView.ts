import commands from "../../../../shared/commands";
import type { UiText, ViewMessage } from "../../../../shared/ViewMessage";
import { createKitButton, createKitIconButton } from "../../ui/button";
import { svgIcons } from "../../ui/icons";
import { renderUiText } from "../../ui/ui-text";
import type { EntryView, EntryContext } from "./entry-types";
import { createEntryFrame, createEntryHeader } from "./EntryFrame";

export class TextEntryView implements EntryView {
    private readonly root = createEntryFrame();
    private readonly text = document.createElement("pre");
    private readonly wrapButton = createKitButton("wrap", () => this.toggleWrap(), { title: "wrap text" });
    private readonly copyButton = createKitIconButton(svgIcons.CopyIcon, () => void navigator.clipboard.writeText(this.dataText()), { title: "Copy to clipboard" });
    private readonly openButton = createKitIconButton(svgIcons.OpenWindowIcon, () => this.openText(), { title: "Open in separate window" });
    private readonly header = createEntryHeader(undefined, [
        this.wrapButton.mount(), this.copyButton.mount(), this.openButton.mount(),
    ])!;
    private scrollTop: number;
    private entry: ViewMessage;
    private wrap: boolean;

    constructor(entry: ViewMessage, private readonly context: EntryContext) {
        this.entry = entry;
        this.wrap = context.getState("wrap", false);
        this.scrollTop = context.getState("scrollTop", 0);
        this.root.classList.add("output-text-block");
        this.text.className = "output-text-content";
        this.root.append(this.header, this.text);
        this.text.addEventListener("scroll", () => { this.scrollTop = this.text.scrollTop; context.setState("scrollTop", this.scrollTop); });
    }

    mount(parent: HTMLElement): void { parent.append(this.root); this.update(this.entry); }
    update(entry: ViewMessage): void {
        this.entry = entry;
        const data = entry.data as { text?: unknown; title?: UiText } | undefined;
        this.header.firstElementChild?.replaceWith(renderUiText(data?.title));
        this.text.textContent = typeof data?.text === "string" ? data.text : "";
        this.text.classList.toggle("wrap", this.wrap);
        this.wrapButton.root.textContent = this.wrap ? "no-wrap" : "wrap";
        this.wrapButton.root.title = this.wrap ? "no-wrap text" : "wrap text";
        this.text.scrollTop = this.scrollTop;
    }
    dispose(): void {
        this.scrollTop = this.text.scrollTop;
        this.context.setState("scrollTop", this.scrollTop);
        this.wrapButton.dispose(); this.copyButton.dispose(); this.openButton.dispose();
        this.root.remove();
    }
    private dataText(): string {
        const data = this.entry.data as { text?: unknown } | undefined;
        return typeof data?.text === "string" ? data.text : "";
    }
    private toggleWrap(): void {
        this.wrap = !this.wrap;
        this.context.setState("wrap", this.wrap);
        this.text.classList.toggle("wrap", this.wrap);
        this.wrapButton.root.textContent = this.wrap ? "no-wrap" : "wrap";
        this.wrapButton.root.title = this.wrap ? "no-wrap text" : "wrap text";
        this.context.rowHeightChanged();
    }

    private openText(): void {
        this.context.sendReply(commands.window.showText({ text: this.dataText(), language: "plaintext" }));
    }
}
