import type { Styles, UiText } from "../../../shared/ViewMessage";

const unitlessStyles = new Set([
    "animationIterationCount", "aspectRatio", "borderImageOutset", "borderImageSlice", "borderImageWidth", "boxFlex",
    "boxFlexGroup", "boxOrdinalGroup", "columnCount", "columns", "fillOpacity", "flex", "flexGrow", "flexPositive",
    "flexShrink", "flexNegative", "flexOrder", "fontWeight", "gridArea", "gridColumn", "gridColumnEnd",
    "gridColumnSpan", "gridColumnStart", "gridRow", "gridRowEnd", "gridRowSpan", "gridRowStart", "lineClamp",
    "lineHeight", "opacity", "order", "orphans", "scale", "floodOpacity", "stopOpacity", "strokeDasharray", "strokeDashoffset",
    "strokeMiterlimit", "strokeOpacity", "strokeWidth", "tabSize", "widows", "zIndex", "zoom",
]);

function styleName(property: string): string {
    if (property.startsWith("--")) return property;
    return property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).replace(/^ms-/, "-ms-");
}

function isUnitlessStyle(property: string): boolean {
    if (unitlessStyles.has(property)) return true;
    const unprefixed = property.replace(/^(Webkit|Moz|O|ms)/, "");
    const normalized = unprefixed ? unprefixed[0].toLowerCase() + unprefixed.slice(1) : unprefixed;
    return unitlessStyles.has(normalized);
}

function applyStyles(element: HTMLElement, styles: Styles): void {
    for (const [property, value] of Object.entries(styles)) {
        const cssName = styleName(property);
        const custom = property.startsWith("--");
        const numeric = typeof value === "number";
        const valueText = numeric && value !== 0 && !custom && !isUnitlessStyle(property) ? `${value}px` : String(value);
        element.style.setProperty(cssName, valueText);
    }
}

export function renderUiText(uiText?: UiText): HTMLSpanElement {
    const root = document.createElement("span");
    root.className = "ui-text";
    if (uiText === undefined || uiText === "") return root;
    if (typeof uiText === "string") {
        root.appendChild(document.createTextNode(uiText));
        return root;
    }
    for (const block of uiText) {
        if (typeof block === "string") root.appendChild(document.createTextNode(block));
        else {
            const span = document.createElement("span");
            span.className = "inner-span";
            if (block.styles && typeof block.styles === "object") applyStyles(span, block.styles);
            span.appendChild(document.createTextNode(block.text));
            root.appendChild(span);
        }
    }
    return root;
}
