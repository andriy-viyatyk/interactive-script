// interactive-script-js: a consoleLog callback that itself uses console.log (e.g. to add a timestamp prefix).
const ui = require("./.jslib/interactive-script-js/index.js").default;
let calls = 0;
ui.on.consoleLog((m) => { calls++; console.log("[" + new Date().toISOString() + "] " + m); });
console.log("hello");
setTimeout(() => { ui.log(`callback was called ${calls} times for 1 console.log in 2 s`); setTimeout(() => process.exit(0), 200); }, 2000);
