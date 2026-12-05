// Times how long the real RunningProcess.onStdout spends assembling/parsing one large single-line command.
// usage: BIG_N=<rows> node big-command-timing.js
const path = require("path");
const { RunningProcess, fakeView } = require("./harness");
const view = fakeView();
const rp = new RunningProcess(view, () => {});
let chunks = 0, busy = 0;
const orig = rp.onStdout;
rp.onStdout = (d) => { chunks++; const t = process.hrtime.bigint(); orig(d); busy += Number(process.hrtime.bigint() - t) / 1e6; };
view.messageToOutput = (m) => {
  if (m.command === "output.grid") console.log(`rows=${process.env.BIG_N}: command ${(JSON.stringify(m).length / 1e6).toFixed(1)} MB in ${chunks} data events; time blocked in onStdout: ${(busy / 1000).toFixed(2)} s`);
  if (m.command === "script.stop") process.exit(0);
};
rp.run(path.resolve(__dirname, "big-command.js"));
