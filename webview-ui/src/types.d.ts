import type { WebViewInput } from "../../shared/types";

declare global {
    interface InitialDocument {
        content: string;
        isCsv: boolean;
    }
    interface Window {
        appInput?: WebViewInput;
        initialDocument?: InitialDocument;
        vscode: {
            postMessage: (message: any) => void;
            setState: (state: any) => void;
            getState: () => any;
        };
    }
}

export {};
