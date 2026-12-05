import { WebViewInput } from "../../shared/types";

declare global {
    interface InitialDocument {
        content: string;
        graphData?: unknown;
        isCsv: boolean;
        viewKind: "grid" | "graph";
    }
    interface Window {
        appInput?: WebViewInput;
        initialDocument?: InitialDocument;
        sendDebugMessage: (message: any) => void;
        isDebug: boolean;
        vscode: {
            postMessage: (message: any) => void;
            setState: (state: any) => void;
            getState: () => any;
        };
    }
}

export {};
