import { GridColumn } from "./commands/output-grid";
import { UiText } from "./ViewMessage";

export type WebViewType = "grid" | "output" | "graph" | "json";

export interface WebViewInput {
    viewType?: WebViewType;
    gridInput?: {
        /** Explicit custom-editor format; mock callers may continue using the legacy data fields. */
        isCsv?: boolean;
        jsonData?: any;
        csvData?: string;
        gridColumns?: GridColumn[];
        gridTitle?: UiText;
    };
    outputInput?: {
        withHeader?: boolean;
        title?: string;
        filePath?: string;
    };
    graphInput?: {
        jsonData?: any;
        graphTitle?: UiText;
    };
}
