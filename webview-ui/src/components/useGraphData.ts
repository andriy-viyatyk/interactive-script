import { isGraphData } from "../document-bootstrap";

export { isGraphData } from "../document-bootstrap";

export function getGraphData(){
    if (window.initialDocument?.viewKind === "graph" && isGraphData(window.initialDocument.graphData)) {
        return { data: window.initialDocument.graphData, title: window.appInput?.gridInput?.gridTitle };
    }
    let data = window.appInput?.graphInput?.jsonData;
    let title = window.appInput?.graphInput?.graphTitle;
    if (isGraphData(data)) {
        return { data, title };
    } else {
        data = window.appInput?.gridInput?.jsonData;
        title = window.appInput?.gridInput?.gridTitle;
        if (isGraphData(data)) {
            return { data, title };
        }
    }
    return { data: { nodes: [], links: [] }, title: "" };
}
