import { WebViewInput } from "../../shared/types";
import { ViewMessage } from "../../shared/ViewMessage";
import { parseJson } from "./common/utils/utils";

function sendDebugMessage(message: ViewMessage<any>) {
    window.postMessage(message, "*");
}

export async function mockData() {
    try {
        const response = await fetch(`/mock/test.json`); // test.json or test.csv
        if (!response.ok) {
            return;
        }
        const data = await response.text();
        const jsonData = parseJson(data);

        // mock input data
        const appInput: WebViewInput = {
            viewType: "grid", // "grid" | "output" | "json"
            gridInput: {
                jsonData: jsonData?.slice(0, 10),
                gridColumns: jsonData ? [
                    { key: "id", dataType: "number" },
                    { key: "name", dataType: "string" },
                    { key: "age", dataType: "number" },
                    { key: "email", dataType: "string" },
                    { key: "status", dataType: "string", options: ["Active", "Inactive"] },
                    { key: "isSelected", dataType: "boolean" }
                ] : undefined,
                csvData: !jsonData && data ? data : undefined,
                gridTitle: [
                    "Test ",
                    { text: "Grid", styles: { color: "pink" } },
                ],
            },
            outputInput: {
                title: "[test.ts]",
                filePath: "d:/projects/interactive-script/test/test.ts",
                withHeader: true,
            },
        };
        window.appInput = appInput;
        window.sendDebugMessage = sendDebugMessage;
        window.isDebug = true;
        window.vscode = {
            postMessage: (message: any) => {
                console.log("Message sent to VSCode:", message);
            },
            setState: (state: any) => {
                console.log("State set in VSCode:", state);
            },
            getState: () => {
                return { someState: "example" };
            },
        };
    } catch (error) {
        console.error("Failed to load test.json:", error);
    }
}
