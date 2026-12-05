// What interactive-script-py does when stdin closes while it waits for a dialog answer
// (this is what an orphaned python sees after Stop kills only the cmd.exe wrapper).
const cp = require("child_process");
const path = require("path");
const env = { ...process.env, PYTHONPATH: [path.resolve(__dirname, "../../interactive-script-py"), path.join(__dirname, "pystub")].join(path.delimiter) };
const c = cp.spawn("python", ["py-dialog.py"], { cwd: __dirname, env });
c.stdout.on("data", (d) => { if (d.toString().includes("input.confirm")) c.stdin.end(); });
c.stderr.on("data", (d) => process.stdout.write("stderr: " + d));
setTimeout(() => {
  console.log(`stdin closed; 5 s later the python process is still running: ${c.exitCode === null}`);
  c.kill(); process.exit(0);
}, 5000);
