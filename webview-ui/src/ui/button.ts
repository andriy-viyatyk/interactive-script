import { createButton, createIconButton, injectStyles } from "av-grid";
import { View } from "./view";
import type { svgIcons } from "./icons";

export type KitIcon = typeof svgIcons[keyof typeof svgIcons];
export interface ButtonOptions { primary?: boolean; title?: string; disabled?: boolean; }
export interface IconButtonOptions { title: string; className?: string; disabled?: boolean; }

export class Button extends View<ButtonOptions> {
    constructor(label: string, action: () => void, options: ButtonOptions = {}) {
        injectStyles();
        const button = createButton(label, "kit-button", options);
        button.classList.add("kit-button");
        button.dataset.type = "button";
        button.toggleAttribute("data-primary", options.primary ?? false);
        button.disabled = options.disabled ?? false;
        button.toggleAttribute("data-disabled", button.disabled);
        button.setAttribute("aria-label", options.title ?? label);
        super(button, options);
        this.listen(button, "click", action);
    }
    protected onUpdate(options: ButtonOptions): void {
        const button = this.root as HTMLButtonElement;
        button.disabled = options.disabled ?? false;
        button.toggleAttribute("data-disabled", button.disabled);
        button.toggleAttribute("data-primary", options.primary ?? false);
        button.setAttribute("aria-label", options.title ?? button.textContent ?? "Button");
        if (options.title) button.title = options.title;
    }
    setDisabled(disabled: boolean): void {
        (this.root as HTMLButtonElement).disabled = disabled;
        this.root.toggleAttribute("data-disabled", disabled);
    }
}

export class IconButton extends View<IconButtonOptions> {
    constructor(icon: KitIcon, action: () => void, options: IconButtonOptions) {
        injectStyles();
        const button = createIconButton(icon, "kit-icon-button", options);
        button.classList.add("kit-icon-button");
        button.dataset.type = "icon-button";
        button.disabled = options.disabled ?? false;
        button.toggleAttribute("data-disabled", button.disabled);
        button.setAttribute("aria-label", options.title);
        super(button, options);
        this.listen(button, "click", action);
    }
    protected onUpdate(options: IconButtonOptions): void {
        const button = this.root as HTMLButtonElement;
        button.disabled = options.disabled ?? false;
        button.toggleAttribute("data-disabled", button.disabled);
        button.setAttribute("aria-label", options.title);
        button.title = options.title;
    }
    setDisabled(disabled: boolean): void {
        (this.root as HTMLButtonElement).disabled = disabled;
        this.root.toggleAttribute("data-disabled", disabled);
    }
}

export function createKitButton(label: string, action: () => void, options: ButtonOptions = {}): Button {
    return new Button(label, action, options);
}

export function createKitIconButton(icon: KitIcon, action: () => void, options: IconButtonOptions): IconButton {
    return new IconButton(icon, action, options);
}
