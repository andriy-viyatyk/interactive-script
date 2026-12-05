// interactive-script-js (compiled to tools/repro/.jslib): subscribe to console.log, then unsubscribe.
// Expected after unsubscribe: console.log output shows in Script UI again.
const ui = require("./.jslib/interactive-script-js/index.js").default;
const sub = ui.on.consoleLog((m) => ui.output.append(m));
console.log("captured while subscribed (goes to the OUTPUT channel, as documented)");
setTimeout(() => {
  sub.unsubscribe();
  console.log("printed AFTER unsubscribe - should appear in Script UI");
  ui.log("ui.log after unsubscribe (a command, so it still shows)");
  setTimeout(() => process.exit(0), 300);
}, 300);
