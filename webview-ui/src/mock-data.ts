import type { WebViewInput } from "../../shared/types";
function parseJson<T = any>(jsonString: string): T | undefined {
    try {
        return JSON.parse(jsonString) as T;
    } catch (error) {
        console.error("Failed to parse JSON:", error);
        return undefined;
    }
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
            viewType: "grid",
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
                    { text: "Grid" },
                ],
            },
            outputInput: {
                title: "[test.ts]",
                filePath: "d:/projects/interactive-script/test/test.ts",
                withHeader: true,
            },
        };
        window.appInput = appInput;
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
