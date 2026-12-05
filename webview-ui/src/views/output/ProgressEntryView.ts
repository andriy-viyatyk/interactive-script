import type { ViewMessage } from "../../../../shared/ViewMessage";
import { h } from "../../ui/dom";
import { svgIcons } from "../../ui/icons";
import { renderUiText } from "../../ui/ui-text";
import type { EntryView } from "./entry-types";

export class ProgressEntryView implements EntryView {
    private readonly root = h("div", { className: "output-progress" });
    constructor(private readonly entry: ViewMessage) {}
    mount(parent: HTMLElement): void { parent.append(this.root); this.update(this.entry); }
    update(entry: ViewMessage): void {
        const data = entry.data as { max?: number; value?: number; label?: Parameters<typeof renderUiText>[0]; completed?: boolean } | undefined;
        this.root.replaceChildren();
        const icon = h("span", {
            className: data?.completed ? "output-progress-check" : "output-progress-spinner",
            role: "img", "aria-label": data?.completed ? "Completed" : "In progress",
        });
        icon.innerHTML = data?.completed ? svgIcons.CheckIcon : svgIcons.ProgressIcon;
        const svg = icon.querySelector("svg");
        svg?.setAttribute("width", "16");
        svg?.setAttribute("height", "16");
        this.root.append(icon);
        if (typeof data?.max === "number" && data.max > 0) {
            const percent = Math.max(0, Math.min(100, ((data.value ?? 0) / data.max) * 100));
            const bar = h("div", { className: "output-progress-bar", role: "progressbar", "aria-valuenow": data.value ?? 0, "aria-valuemax": data.max });
            const fill = h("span", { className: "output-progress-fill" });
            fill.style.width = `${percent}%`;
            bar.append(fill, h("span", { className: "output-progress-percent" }, `${percent.toFixed(0)}%`));
            this.root.append(bar);
        }
        this.root.append(renderUiText(data?.label));
    }
    dispose(): void { this.root.remove(); }
}
