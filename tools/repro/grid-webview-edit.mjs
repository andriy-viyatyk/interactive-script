// Sends the exact message GridViewModel.onDataChanged() sends after a cell edit, from inside the grid webview.
import { connect, listTargets } from "../dev-instance/cdp.mjs";
const t = (await listTargets(Number(process.env.DEV_CDP_PORT || 9343))).find((t) => t.type === "iframe" && t.url.includes("vscode-webview") && !t.url.includes("webviewView"));
const cdp = await connect(t.webSocketDebuggerUrl);
const content = JSON.stringify([{ name: "cell edited in grid", value: Number(process.argv[2] || 1) }], null, 4);
const r = await cdp.send("Runtime.evaluate", { expression: `(() => { const w = document.querySelector("iframe").contentWindow; w.vscode.postMessage({ command: "gridEditor.changed", commandId: "x", data: { content: ${JSON.stringify(content)} } }); return "sent"; })()`, returnByValue: true });
console.log(r.result.value ?? JSON.stringify(r));
cdp.close();
