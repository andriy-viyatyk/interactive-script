// Reads/reset the gridEditor.changed counter installed in the grid editor webview (dev instance).
import { connect, listTargets } from "../dev-instance/cdp.mjs";
const t = (await listTargets(Number(process.env.DEV_CDP_PORT || 9343))).find((t) => t.type === "iframe" && t.url.includes("vscode-webview") && !t.url.includes("webviewView"));
const cdp = await connect(t.webSocketDebuggerUrl);
const expr = process.argv[2] === "install"
  ? `(() => { const w = document.querySelector("iframe").contentWindow; w.__n = 0; if (!w.__inst) { w.__inst = 1; w.addEventListener("message", (e) => { if (e.data && e.data.command === "gridEditor.changed") w.__n++; }); } return 0; })()`
  : `(() => { const w = document.querySelector("iframe").contentWindow; const n = w.__n; w.__n = 0; return n; })()`;
const r = await cdp.send("Runtime.evaluate", { expression: expr, returnByValue: true });
console.log(process.argv[2] === "install" ? "installed" : "gridEditor.changed messages received by the grid webview: " + r.result.value);
cdp.close();
