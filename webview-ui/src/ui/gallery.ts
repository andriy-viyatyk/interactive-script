import type { MenuItem, VirtualListItem } from "av-grid";
import { h } from "./dom";
import { svgIcons } from "./icons";
import { renderUiText } from "./ui-text";
import { Button, IconButton } from "./button";
import { TextField } from "./text-field";
import { TextArea } from "./text-area";
import { Checkbox } from "./checkbox";
import { Radio } from "./radio";
import { ComboSelect } from "./combo-select";
import { showMenu } from "./menu";
import { createSpinner } from "./spinner";
import { PopoverView } from "./popover";
import type { View } from "./view";
import "./gallery.css";

const items: VirtualListItem[] = [
    { value: "dark", label: "Dark" }, { value: "light", label: "Light" },
    { value: "contrast", label: "High contrast" }, { value: "disabled", label: "Disabled item", disabled: true },
];

export function mountGallery(root: HTMLElement): () => void {
    const query = new URLSearchParams(location.search);
    const theme = query.get("theme");
    const themeClasses = { dark: "vscode-dark", light: "vscode-light", "high-contrast": "vscode-high-contrast" } as const;
    document.body.classList.remove("vscode-dark", "vscode-light", "vscode-high-contrast");
    const allowedTheme = theme && Object.prototype.hasOwnProperty.call(themeClasses, theme)
        ? themeClasses[theme as keyof typeof themeClasses]
        : "vscode-dark";
    document.body.classList.add(allowedTheme);

    const status = h("output", { className: "kit-gallery-status", "aria-live": "polite" }, "Ready");
    let controls: View<any>[] = [];
    const makeControlsSection = (): HTMLElement => {
        const button = new Button("Button", () => { status.value = "Button clicked"; });
        const iconButton = new IconButton(svgIcons.CheckIcon, () => { status.value = "Icon button clicked"; }, { title: "Confirm action" });
        const trailing = new IconButton(svgIcons.CloseIcon, () => { status.value = "End button clicked"; }, { title: "Clear field" });
        const field = new TextField({ placeholder: "Type to update the status", endButtons: [trailing], onInput: (value) => { status.value = `Input: ${value}`; } });
        const area = new TextArea({ value: "Resize me by typing or updating", onInput: (value) => { status.value = `Textarea: ${value.length} characters`; } });
        const checkbox = new Checkbox({ label: "Check me", onChange: (checked) => { status.value = `Checkbox: ${checked}`; } });
        const radioA = new Radio({ label: "First", name: "kit-gallery-radio", value: "first", checked: true, onChange: (value) => { status.value = `Radio: ${value}`; } });
        const radioB = new Radio({ label: "Second", name: "kit-gallery-radio", value: "second", onChange: (value) => { status.value = `Radio: ${value}`; } });
        const combo = new ComboSelect({ items, placeholder: "Filter choices", onChange: (value) => { status.value = `Selected: ${value}`; } });
        controls = [button, iconButton, trailing, field, area, checkbox, radioA, radioB, combo];
        return h("section", {}, h("h2", {}, "Buttons and fields"), ...controls.map((control) => control.mount()));
    };

    const sections: HTMLElement[] = [];
    sections.push(h("section", {}, h("h2", {}, "Static icons"), ...Object.keys(svgIcons).map((name) => h("div", { className: "kit-gallery-icon" }, h("span", { "aria-hidden": "true" }), name))));
    for (const [index, icon] of Object.values(svgIcons).entries()) (sections[0].children[index + 1].firstElementChild as HTMLElement).innerHTML = icon;
    sections.push(h("section", {}, h("h2", {}, "Text"), renderUiText("Plain text keeps  spaces\nand newlines."), renderUiText([" Before ", { text: "styled", styles: { fontWeight: 700, marginInlineStart: 4, opacity: 0.8 } }, " after"])));
    let controlsSection = makeControlsSection();
    sections.push(controlsSection);

    const menuButton = h("button", { type: "button", className: "kit-gallery-action" }, "Open menu");
    menuButton.addEventListener("click", async () => {
        const menuItems: MenuItem[] = [{ label: "First action", onClick: () => { status.value = "Menu: first action"; } }, { label: "Second action", onClick: () => { status.value = "Menu: second action"; } }];
        const picked = await showMenu({ anchor: menuButton, items: menuItems });
        if (!picked) status.value = "Menu dismissed";
    });
    const popoverButton = h("button", { type: "button", className: "kit-gallery-action" }, "Open popover");
    popoverButton.addEventListener("click", () => {
        const popover = new PopoverView({ anchor: popoverButton, autoFocus: false });
        popover.content.append(h("p", {}, "Outside click or Escape closes this popover."));
        popover.mount();
        void popover.show().then(() => popover.dispose());
    });
    sections.push(h("section", {}, h("h2", {}, "Floating controls"), menuButton, popoverButton, createSpinner(), status));

    const remount = h("button", { type: "button", className: "kit-gallery-action" }, "Dispose and remount controls");
    const dispose = () => { for (const control of controls) control.dispose(); };
    remount.addEventListener("click", () => {
        dispose();
        const nextSection = makeControlsSection();
        controlsSection.replaceWith(nextSection);
        controlsSection = nextSection;
        status.value = "Controls remounted";
    });
    const gallery = h("main", { className: "kit-gallery" }, h("h1", {}, "Vanilla UI kit gallery"), remount, ...sections);
    root.replaceChildren(gallery);
    return () => { dispose(); root.replaceChildren(); };
}
