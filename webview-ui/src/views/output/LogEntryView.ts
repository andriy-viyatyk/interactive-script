import type { ViewMessage } from "../../../../shared/ViewMessage";
import { renderUiText } from "../../ui/ui-text";
import type { EntryView } from "./entry-types";

export class LogEntryView implements EntryView {
    private root = document.createElement("div");
    constructor(private entry: ViewMessage) {
        this.root.className = `output-log output-log-${entry.command.split(".").pop() ?? "log"}`;
    }
    mount(parent: HTMLElement): void { parent.append(this.root); this.update(this.entry); }
    update(entry: ViewMessage): void {
        this.entry = entry;
        this.root.replaceChildren(renderUiText(entry.data));
    }
    dispose(): void { this.root.remove(); }
}
