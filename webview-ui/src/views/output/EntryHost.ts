import type { ViewMessage } from "../../../../shared/ViewMessage";
import { h } from "../../ui/dom";
import { createEntry } from "./entry-factories";
import type { EntryContext, EntryView } from "./entry-types";

export class EntryHost {
    readonly root = h("div", { "data-output-entry": "" });
    private view?: EntryView;
    private message: ViewMessage;
    private inner = h("div", { className: "output-entry-content" });
    private context: EntryContext;

    constructor(message: ViewMessage, context: EntryContext) {
        this.message = message;
        this.context = context;
        this.root.append(this.inner);
        this.render();
    }

    update(message: ViewMessage, context: EntryContext): void {
        // The list re-renders every visible row on each append; an unchanged message must not rebuild the entry
        // (a rebuilt dialog loses its focus and caret). The model replaces the object when a message changes.
        if (message === this.message) {
            this.context = context;
            return;
        }
        if (message.command !== this.message.command) {
            this.release();
            this.message = message;
            this.context = context;
            this.inner = h("div", { className: "output-entry-content" });
            this.root.replaceChildren(this.inner);
            this.render();
            return;
        }
        this.message = message;
        this.context = context;
        this.root.dataset.command = message.command;
        this.root.dataset.commandId = message.commandId;
        try { this.view?.update(message); }
        catch (error) { this.showError(error); }
    }

    dispose(): void { this.release(); this.root.remove(); }

    private render(): void {
        this.root.dataset.command = this.message.command;
        this.root.dataset.commandId = this.message.commandId;
        try {
            const view = createEntry(this.message, this.context);
            if (!view) throw new Error(`No entry view registered for ${this.message.command}`);
            this.view = view;
            view.mount(this.inner);
        } catch (error) { this.showError(error); }
    }

    private showError(error: unknown): void {
        try { this.view?.dispose(); } catch (disposeError) { console.debug("Output entry disposal failed", disposeError); }
        this.view = undefined;
        const detail = error instanceof Error ? error.message : String(error);
        this.inner.replaceChildren(
            h("p", { className: "output-error-title" }, "Something went wrong with this command"),
            h("pre", { className: "output-error-json" }, JSON.stringify(this.message, null, 2)),
            h("p", { className: "output-error-label" }, "Error"),
            h("pre", { className: "output-error-message" }, detail),
        );
    }

    private release(): void {
        try { this.view?.dispose(); } catch (error) { console.debug("Output entry disposal failed", error); }
        this.view = undefined;
    }
}
