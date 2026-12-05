import { h } from "./dom";

export function createSpinner(label = "Loading"): HTMLSpanElement {
    const spinner = h("span", { className: "kit-spinner", role: "status", "aria-label": label }, h("span", { "aria-hidden": "true" }));
    spinner.dataset.type = "spinner";
    return spinner;
}
