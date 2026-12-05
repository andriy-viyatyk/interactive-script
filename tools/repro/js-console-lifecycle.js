// Replacement, idempotence, cross-stream guarding and natural exit after the final off.
const ui = require("./.jslib/interactive-script-js/index.js").default;
let firstCalls = 0;
let latestCalls = 0;
let errorCalls = 0;

const first = ui.on.consoleLog(() => { firstCalls++; });
const latest = ui.on.consoleLog(() => { latestCalls++; console.error("guarded cross-stream output"); });
const errors = ui.on.consoleError(() => { errorCalls++; console.log("guarded error callback output"); });
first.unsubscribe();
first.unsubscribe();
console.log("latest subscription receives this line");
// stderr is a separate pipe from the stdout command stream: wait until the host has processed on/off before writing
// to stderr, otherwise the line can overtake the command (documented limitation).
const hostDelay = 150;
setTimeout(() => {
  console.error("error subscription receives this line");
  setTimeout(() => {
    latest.unsubscribe();
    latest.unsubscribe();
    errors.unsubscribe();
    console.log("normal output after final unsubscribe");
    setTimeout(() => {
      console.error("normal error after final unsubscribe");
      ui.log(`lifecycle counts first=${firstCalls} latest=${latestCalls} error=${errorCalls}`);
    }, hostDelay);
  }, hostDelay);
}, hostDelay);
