// Starts a script with the real RunningProcess.run(), presses "Stop" (rp.stop()) after 1.5 s,
// then checks whether the script process is still alive.
// usage: node stop-kill.js <script>
const path = require("path");
const cp = require("child_process");
const { RunningProcess, fakeView } = require("./harness");
process.env.PYTHONPATH = [path.resolve(__dirname, "../../interactive-script-py"), path.join(__dirname, "pystub")].join(path.delimiter);
const file = path.resolve(process.argv[2]);
const view = fakeView();
const rp = new RunningProcess(view, () => {});
let pid;
const orig = view.messageToOutput;
view.messageToOutput = (m) => {
  orig(m);
  const txt = Array.isArray(m.data) ? m.data.map((p) => (typeof p === "string" ? p : p.text)).join("") : String(m.data);
  const mm = /pid (\d+)/.exec(txt);
  if (mm) pid = Number(mm[1]);
  if (m.command === "script.stop") console.log("extension view got script.stop (UI shows the script as finished)");
};
rp.run(file);
setTimeout(() => {
  console.log(`child pid ${rp.child && rp.child.pid}, script pid ${pid} -> pressing Stop`);
  rp.stop();
  if (!pid) {
    console.log("script PID was not observed; process-tree state cannot be checked");
    process.exit(0);
  }
  setTimeout(() => {
    const alive = cp.execSync(`tasklist /FI "PID eq ${pid}" /NH`).toString();
    console.log("script process after Stop + 8s:", /\d/.test(alive) ? "STILL RUNNING -> " + alive.trim() : "gone");
    if (/\d/.test(alive)) { cp.execSync(`taskkill /F /T /PID ${pid}`); console.log("(cleaned up by repro)"); }
    process.exit(0);
  }, 8000);
}, 1500);
