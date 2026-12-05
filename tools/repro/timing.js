// Runs a script via the real RunningProcess.run() and prints when each log line reached the view.
const path = require("path");
const { RunningProcess, fakeView } = require("./harness");
const view = fakeView(); const rp = new RunningProcess(view, () => {}); const t0 = Date.now();
view.messageToOutput = (m) => {
  if (m.command === "log.log" && Array.isArray(m.data)) console.log(`  +${((Date.now() - t0) / 1000).toFixed(1)}s  ${m.data.map((p) => p.text).join("").trim()}`);
  if (m.command === "script.stop") process.exit(0);
};
rp.run(path.resolve(process.argv[2]));
