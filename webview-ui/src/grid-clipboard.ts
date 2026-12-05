interface ClipboardGrid {
    readonly element: HTMLElement;
    getSelectionText(mode?: "copy" | "copyWithHeaders"): string;
    cut(): Promise<unknown>;
    paste(): Promise<unknown>;
}

function isGridTarget(grid: ClipboardGrid, target: EventTarget | null): boolean {
    if (!(target instanceof Element) || !grid.element.contains(target)) return false;
    return !target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])");
}

/** Route VS Code webview clipboard shortcuts through av-grid's public clipboard API. */
export function installGridClipboard(host: HTMLElement, grid: ClipboardGrid): () => void {
    const keydown = (event: KeyboardEvent) => {
        if (!isGridTarget(grid, event.target) || event.altKey) return;
        if (event.ctrlKey || event.metaKey) {
            const key = event.key.toLowerCase();
            if (key === "c") {
                event.preventDefault(); event.stopPropagation();
                void navigator.clipboard.writeText(grid.getSelectionText(event.shiftKey ? "copyWithHeaders" : "copy"));
            } else if (key === "x") {
                event.preventDefault(); event.stopPropagation(); void grid.cut();
            } else if (key === "v") {
                event.preventDefault(); event.stopPropagation(); void grid.paste();
            }
        } else if (event.shiftKey && event.key === "Insert") {
            event.preventDefault(); event.stopPropagation(); void grid.paste();
        }
    };
    const clipboard = (event: ClipboardEvent) => {
        if (!isGridTarget(grid, event.target)) return;
        event.preventDefault();
        event.stopPropagation();
    };
    host.addEventListener("keydown", keydown, true);
    for (const type of ["copy", "cut", "paste"] as const) host.addEventListener(type, clipboard, true);
    return () => {
        host.removeEventListener("keydown", keydown, true);
        for (const type of ["copy", "cut", "paste"] as const) host.removeEventListener(type, clipboard, true);
    };
}
