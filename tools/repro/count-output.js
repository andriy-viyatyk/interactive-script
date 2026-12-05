// Runs a script via the real RunningProcess.run() and counts the plain log lines that reached the view.
const path = require("path");
const { RunningProcess, fakeView } = require("./harness");
const view = fakeView();
const rp = new RunningProcess(view, () => {});
const BUSY = Number(process.env.BUSY || 0);
const broken = []; let n = 0, last = false, exitSeen = false, afterExit = 0;
view.messageToOutput = (m) => {
  if (BUSY) { const e = Date.now() + BUSY; while (Date.now() < e); }
  if (m.command === "log.log" && Array.isArray(m.data)) {
    const t = m.data.map((p) => p.text).join("");
    if (/^line [0-9]+ x{60}$/.test(t)) n++; else if (t !== "LAST LINE" && !t.startsWith("[ ")) broken.push(t);
    if (t === "LAST LINE") last = true;
    if (t.includes("exit code")) exitSeen = true;
  }
  if (m.command === "script.stop") {
    console.log(`lines received: ${n} / 100000, LAST LINE received: ${last}; fragments: ${broken.length}, e.g. ${JSON.stringify(broken.slice(0, 2))}`);
    process.exit(0);
  }
};
rp.run(path.resolve(process.argv[2]));
