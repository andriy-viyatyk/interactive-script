import { Popover, injectStyles } from "av-grid";
import type { PopoverOptions } from "av-grid";
import { View } from "./view";

export class PopoverView extends View<PopoverOptions> {
    readonly popover: Popover;
    constructor(options: PopoverOptions) {
        injectStyles();
        const popover = new Popover(options);
        popover.root.classList.add("kit-popover");
        popover.root.dataset.type = "popover";
        popover.content.classList.add("kit-popover-content");
        super(popover.root, options); this.popover = popover;
        this.own(() => popover.destroy());
    }
    protected onUpdate(): void {}
    show(): Promise<void | undefined> { return this.popover.show(); }
    close(): void { this.popover.close(); }
    destroy(): void { this.popover.destroy(); }
    get content(): HTMLElement { return this.popover.content; }
}
