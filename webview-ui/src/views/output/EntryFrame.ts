import type { UiText } from "../../../../shared/ViewMessage";
import { h } from "../../ui/dom";
import { renderUiText } from "../../ui/ui-text";

export interface EntryFrameOptions {
    active?: boolean;
    inline?: boolean;
}

export function createEntryFrame(options: EntryFrameOptions = {}): HTMLDivElement {
    return h("div", {
        className: `output-entry-frame${options.inline ? " inline" : ""}`,
        "data-active": String(options.active ?? false),
    });
}

export function createEntryHeader(title?: UiText, actions: readonly Node[] = []): HTMLDivElement | undefined {
    if (!title && actions.length === 0) return undefined;
    const root = h("div", { className: "output-entry-header" });
    root.append(renderUiText(title), h("div", { className: "output-entry-header-space" }), ...actions);
    return root;
}
