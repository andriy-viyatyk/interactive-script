import type { WebViewType } from "../../shared/types";
import { h } from "./ui/dom";
import { renderUiText } from "./ui/ui-text";
import { receiveInitialDocument } from "./document-bootstrap";
import "./index.css";
import "./theme.css";
import "./handleVSCodeDoubleFocus";

declare function acquireVsCodeApi(): Window["vscode"];

if (typeof acquireVsCodeApi === "function") window.vscode = acquireVsCodeApi();
else console.error("acquireVsCodeApi is not available");

type MountView = (root: HTMLElement) => void;
type ViewLoader = () => Promise<MountView>;

const dispatch: Record<WebViewType, ViewLoader> = {
    grid: () => import("./views/grid-editor/GridEditorView").then((module) => module.mountGridEditor),
    json: () => import("./views/grid-editor/GridEditorView").then((module) => module.mountGridEditor),
    output: () => import("./views/output/OutputView").then((module) => module.mountOutputView),
};

function isWebViewType(value: unknown): value is WebViewType {
    return typeof value === "string" && Object.prototype.hasOwnProperty.call(dispatch, value);
}

function showError(root: HTMLElement, message: string): void {
    root.replaceChildren(h("main", { className: "startup-error" }, renderUiText(message)));
}

async function start(): Promise<void> {
    const root = document.getElementById("root");
    if (!root) throw new Error("Webview root element is missing");

    if (import.meta.env.DEV && new URLSearchParams(location.search).get("gallery") === "1") {
        const { mountGallery } = await import("./ui/gallery");
        mountGallery(root);
        return;
    }

    if (import.meta.env.DEV) {
        const { mockData } = await import("./mock-data");
        await mockData();
    } else {
        const appInput = window.appInput;
        if ((appInput?.viewType === "grid" || appInput?.viewType === "json") && appInput.gridInput) {
            window.initialDocument = await receiveInitialDocument();
            appInput.viewType = window.initialDocument.isCsv ? "grid" : "json";
        }
    }

    const viewType: unknown = window.appInput?.viewType;
    if (!isWebViewType(viewType)) {
        showError(root, "Unknown panel type. The panel could not be opened.");
        return;
    }
    const mount = await dispatch[viewType]();
    mount(root);
}

void start().catch((error: unknown) => {
    console.error("Unable to start the Script UI webview", error);
    const root = document.getElementById("root");
    if (root) showError(root, "The panel could not be loaded. See the developer console for details.");
});
