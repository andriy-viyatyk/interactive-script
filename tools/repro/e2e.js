// Runs a script through the real RunningProcess.run() (spawn + stdout parsing) with a stub vscode.
// usage: node e2e.js <script> [timeoutMs]
const path = require("path");
const { RunningProcess, fakeView, calls } = require("./harness");
// Opt in to the legacy Windows PowerShell 5.1 shim only when explicitly requested.
if (process.env.LEGACY_SHIM) process.env.PATH = path.join(__dirname, "shim") + path.delimiter + process.env.PATH;

process.env.PYTHONPATH = [path.resolve(__dirname, "../../interactive-script-py"), path.join(__dirname, "pystub")].join(path.delimiter);
process.on("uncaughtException", (e) => console.log("  [UNCAUGHT in extension host] " + e.code + " " + e.message));
const usage = "Usage: node tools/repro/e2e.js <script> [timeoutMs]";
const args = process.argv.slice(2);
const timeout = args.length === 2 ? Number(args[1]) : 20000;
if (args.length < 1 || args.length > 2 || !args[0] ||
    (args.length === 2 && (!Number.isFinite(timeout) || !Number.isInteger(timeout) || timeout <= 0))) {
  console.error(usage);
  process.exit(2);
}
const file = path.resolve(args[0]);
const view = fakeView();
const rp = new RunningProcess(view, () => {});
const show = (m) => {
  if (m.command && m.command.startsWith("log.")) {
    const d = Array.isArray(m.data) ? m.data.map((p) => (typeof p === "string" ? p : p.text)).join("") : m.data;
    return `${m.command} ${JSON.stringify(d)}`;
  }
  return `${m.command} ${JSON.stringify(m.data)?.slice(0, 100)}`;
};
const t = setTimeout(() => { console.log("TIMEOUT"); finish(1); }, timeout);
let printed = 0;
let finished = false;
function finish(code = 0) {
  if (finished) return;
  finished = true;
  clearTimeout(t);
  const flushAndExit = () => {
    view.messages.slice(printed).forEach((m) => console.log("  " + show(m)));
    if (rp.unprocessedLine) console.log("  [never processed]: " + JSON.stringify(rp.unprocessedLine.slice(0, 300)));
    process.exit(code);
  };
  if (code !== 0) {
    rp.stop();
    // Allow the process-tree kill and its close events to run, but keep timeout cleanup bounded.
    setTimeout(flushAndExit, 750);
  } else {
    flushAndExit();
  }
}
const orig = view.messageToOutput;
const BUSY = Number(process.env.BUSY || 0);
const REPLY = process.env.REPLY;
view.messageToOutput = (m) => { orig(m); if (REPLY && /^(input|inline)./.test(m.command)) setTimeout(() => view.onOutputMessage.send({ ...m, data: { ...m.data, result: REPLY } }), Number(process.env.REPLY_DELAY || 10)); if (BUSY) { const e = Date.now() + BUSY; while (Date.now() < e); } if (m.command === "script.stop") setTimeout(finish, 50); };
rp.run(file);
