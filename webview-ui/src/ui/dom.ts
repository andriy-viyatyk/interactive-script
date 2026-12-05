export type Child = Node | string | number | null | undefined | false;
export type ElementAttributes<T extends HTMLElement> = Partial<T> & Record<string, unknown>;

export function h<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attributes?: ElementAttributes<HTMLElementTagNameMap[K]> | null,
    ...children: Child[]
): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes ?? {})) {
        if (value === undefined || value === null || value === false) continue;
        if (name.startsWith("on") && typeof value === "function") {
            element.addEventListener(name.slice(2).toLowerCase(), value as EventListener);
        } else if (name === "className") {
            element.className = String(value);
        } else if (name in element && !name.startsWith("data-") && !name.startsWith("aria-")) {
            const current = (element as unknown as Record<string, unknown>)[name];
            if (typeof current === "boolean") (element as unknown as Record<string, unknown>)[name] = Boolean(value);
            else if (value !== true) (element as unknown as Record<string, unknown>)[name] = value;
        } else if (value === true) {
            element.setAttribute(name, "");
        } else {
            element.setAttribute(name, String(value));
        }
    }
    appendChildren(element, children);
    return element;
}

export function appendChildren(parent: Node, children: readonly Child[]): void {
    for (const child of children) {
        if (child === null || child === undefined || child === false) continue;
        parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
    }
}
