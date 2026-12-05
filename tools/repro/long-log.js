// Long-log timing fixture (EPIC-009): logs N plain lines, then "LAST LINE", and exits.
// Run in the test instance: node tools/repro-webview/09-long-log.mjs
const ui = require("interactive-script-js").default ?? require("interactive-script-js");
const count = Number(process.env.LONG_LOG_COUNT || 10000);
for (let index = 1; index <= count; index++) ui.log(`line ${index} ${"x".repeat(40)}`);
ui.log("LAST LINE");
setTimeout(() => process.exit(0), 200);
