// Runs a script through the real RunningProcess.run() (spawn + stdout parsing) with a stub vscode.
// usage: node e2e.js <script> [timeoutMs]
const path = require("path");
const { RunningProcess, fakeView, calls } = require("./harness");
// Windows PowerShell 5.1 stands in for pwsh 7 via shim/pwsh.cmd (pwsh is not installed here)
if (!process.env.NO_SHIM) process.env.PATH = path.join(__dirname, "shim") + path.delimiter + process.env.PATH;

process.env.PYTHONPATH = [path.resolve(__dirname, "../../interactive-script-py"), path.join(__dirname, "pystub")].join(path.delimiter);
process.on("uncaughtException", (e) => console.log("  [UNCAUGHT in extension host] " + e.code + " " + e.message));
const file = path.resolve(process.argv[2]);
const timeout = Number(process.argv[3] || 20000);
const view = fakeView();
const rp = new RunningProcess(view, () => {});
const show = (m) => {
  if (m.command && m.command.startsWith("log.")) {
    const d = Array.isArray(m.data) ? m.data.map((p) => (typeof p === "string" ? p : p.text)).join("") : m.data;
    return `${m.command} ${JSON.stringify(d)}`;
  }
  return `${m.command} ${JSON.stringify(m.data)?.slice(0, 100)}`;
};
const t = setTimeout(() => { console.log("TIMEOUT"); finish(); }, timeout);
let printed = 0;
function finish() {
  clearTimeout(t);
  view.messages.slice(printed).forEach((m) => console.log("  " + show(m)));
  if (rp.unprocessedLine) console.log("  [never processed]: " + JSON.stringify(rp.unprocessedLine.slice(0, 300)));
  process.exit(0);
}
const orig = view.messageToOutput;
const BUSY = Number(process.env.BUSY || 0);
const REPLY = process.env.REPLY;
view.messageToOutput = (m) => { orig(m); if (REPLY && /^(input|inline)./.test(m.command)) setTimeout(() => view.onOutputMessage.send({ ...m, data: { ...m.data, result: REPLY } }), Number(process.env.REPLY_DELAY || 10)); if (BUSY) { const e = Date.now() + BUSY; while (Date.now() < e); } if (m.command === "script.stop") setTimeout(finish, 50); };
rp.run(file);
